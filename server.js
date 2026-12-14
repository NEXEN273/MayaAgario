const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const PORT = process.env.PORT || 3000;

let players = {};
let foods = [];

function randomPosition() {
    return {
        x: Math.random() * 3000,
        y: Math.random() * 3000
    };
}

function createFood() {
    const pos = randomPosition();

    foods.push({
        id: Math.random().toString(36).slice(2),
        x: pos.x,
        y: pos.y,
        mass: 3
    });
}

for (let i = 0; i < 250; i++) {
    createFood();
}

io.on("connection", socket => {
    const pos = randomPosition();

    players[socket.id] = {
        id: socket.id,
        name: "Jugador",
        cells: [{
            x: pos.x,
            y: pos.y,
            mass: 100,
            vx: 0,
            vy: 0,
            mergeAt: 0
        }],
        target: { x: pos.x, y: pos.y },
        divisions: 0,
        lastFood: 0
    };

    socket.emit("gameState", {
        players,
        foods
    });

    socket.broadcast.emit("newPlayer", players[socket.id]);

    socket.on("setName", name => {
        const p = players[socket.id];
        if (!p) return;

        p.name = String(name).slice(0, 15);
        io.emit("playerUpdated", p);
    });

    socket.on("move", target => {
        const p = players[socket.id];
        if (!p) return;

        p.target = {
            x: Number(target.x) || 0,
            y: Number(target.y) || 0
        };
    });

    // DIVIDIRSE
    socket.on("split", () => {
        const p = players[socket.id];
        if (!p || p.divisions >= 6) return;

        const oldCells = p.cells.slice();
        let added = 0;

        const mergeTime = Date.now() + 60000;

        for (const cell of oldCells) {
            if (p.cells.length >= 64) break;
            if (cell.mass < 2) continue;

            const half = cell.mass / 2;
            cell.mass = half;
            cell.mergeAt = mergeTime;

            const dx = p.target.x - cell.x;
            const dy = p.target.y - cell.y;
            const distance = Math.sqrt(dx * dx + dy * dy) || 1;

            p.cells.push({
                x: cell.x,
                y: cell.y,
                mass: half,
                vx: (dx / distance) * 18,
                vy: (dy / distance) * 18,
                mergeAt: mergeTime
            });

            added++;
        }

        if (added > 0) {
            p.divisions++;
        }
    });

    // DISPARAR BOLITAS CON W
    socket.on("shootFood", () => {
        const p = players[socket.id];
        if (!p) return;

        const now = Date.now();

        if (now - p.lastFood < 150) return;

        p.lastFood = now;

        for (const cell of p.cells) {
            const dx = p.target.x - cell.x;
            const dy = p.target.y - cell.y;
            const distance = Math.sqrt(dx * dx + dy * dy) || 1;

            const launchDistance = Math.sqrt(cell.mass) * 3 + 25;

            foods.push({
                id: Math.random().toString(36).slice(2),
                x: cell.x + (dx / distance) * launchDistance,
                y: cell.y + (dy / distance) * launchDistance,
                mass: 3,
                vx: (dx / distance) * 10,
                vy: (dy / distance) * 10
            });
        }
    });

    socket.on("disconnect", () => {
        delete players[socket.id];
        io.emit("playerDisconnected", socket.id);
    });
});

// ACTUALIZACIÓN DEL JUEGO
setInterval(() => {
    const now = Date.now();

    // MOVIMIENTO DE LAS BOLITAS DISPARADAS
    for (const food of foods) {
        if (food.vx || food.vy) {
            food.x += food.vx || 0;
            food.y += food.vy || 0;

            food.vx = (food.vx || 0) * 0.94;
            food.vy = (food.vy || 0) * 0.94;
        }
    }

    for (const id in players) {
        const p = players[id];

        // MOVIMIENTO DE LAS BOLAS
        for (const cell of p.cells) {
            const dx = p.target.x - cell.x;
            const dy = p.target.y - cell.y;
            const distance = Math.sqrt(dx * dx + dy * dy);

            if (distance > 5) {
                const speed = Math.max(
                    1.5,
                    5 - Math.sqrt(cell.mass) * 0.08
                );

                cell.x += (dx / distance) * speed;
                cell.y += (dy / distance) * speed;
            }

            cell.x += cell.vx || 0;
            cell.y += cell.vy || 0;

            cell.vx = (cell.vx || 0) * 0.90;
            cell.vy = (cell.vy || 0) * 0.90;
        }

        // COMER COMIDA
        for (const cell of p.cells) {
            for (let i = foods.length - 1; i >= 0; i--) {
                const food = foods[i];

                const dx = cell.x - food.x;
                const dy = cell.y - food.y;
                const radius = Math.sqrt(cell.mass) * 3 + 12;

                if (dx * dx + dy * dy < radius * radius) {
                    cell.mass += food.mass;
                    foods.splice(i, 1);
                    createFood();
                }
            }
        }

        // SEPARAR LAS BOLAS DURANTE EL MINUTO
        for (let vuelta = 0; vuelta < 3; vuelta++) {
            for (let i = 0; i < p.cells.length; i++) {
                for (let j = i + 1; j < p.cells.length; j++) {
                    const a = p.cells[i];
                    const b = p.cells[j];

                    const radiusA = Math.sqrt(a.mass) * 3;
                    const radiusB = Math.sqrt(b.mass) * 3;

                    const dx = b.x - a.x;
                    const dy = b.y - a.y;

                    let distance = Math.sqrt(dx * dx + dy * dy);

                    if (distance === 0) {
                        const angle = (i + j + 1) * 2.4;

                        b.x += Math.cos(angle);
                        b.y += Math.sin(angle);

                        distance = 1;
                    }

                    const locked =
                        now < Math.max(
                            a.mergeAt || 0,
                            b.mergeAt || 0
                        );

                    if (locked) {
                        const minimumDistance =
                            radiusA + radiusB + 3;

                        if (distance < minimumDistance) {
                            const overlap =
                                minimumDistance - distance;

                            const nx = dx / distance;
                            const ny = dy / distance;

                            a.x -= nx * overlap / 2;
                            a.y -= ny * overlap / 2;

                            b.x += nx * overlap / 2;
                            b.y += ny * overlap / 2;
                        }
                    }
                }
            }
        }

        // FUSIONAR DESPUÉS DE 60 SEGUNDOS
        for (let i = 0; i < p.cells.length; i++) {
            for (let j = i + 1; j < p.cells.length; j++) {
                const a = p.cells[i];
                const b = p.cells[j];

                if (now < (a.mergeAt || 0)) continue;
                if (now < (b.mergeAt || 0)) continue;

                const dx = b.x - a.x;
                const dy = b.y - a.y;

                const distance = Math.sqrt(dx * dx + dy * dy);

                const radiusA = Math.sqrt(a.mass) * 3;
                const radiusB = Math.sqrt(b.mass) * 3;

                if (distance < radiusA + radiusB) {
                    const totalMass = a.mass + b.mass;

                    a.x = (
                        a.x * a.mass +
                        b.x * b.mass
                    ) / totalMass;

                    a.y = (
                        a.y * a.mass +
                        b.y * b.mass
                    ) / totalMass;

                    a.mass = totalMass;

                    p.cells.splice(j, 1);
                    j--;
                }
            }
        }

        if (p.cells.length === 1) {
            p.divisions = 0;
        }
    }

    io.emit("gameState", {
        players,
        foods
    });

}, 50);

server.listen(PORT, () => {
    console.log("MayaAgario funcionando en el puerto " + PORT);
});
