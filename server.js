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

function cellRadius(cell) {
    return Math.sqrt(cell.mass) * 3 + 12;
}

// COLISIONES: EVITAR QUE LAS BOLAS SE TRASPASEN
function separateCells(p, now) {
    for (let pass = 0; pass < 6; pass++) {
        for (let i = 0; i < p.cells.length; i++) {
            for (let j = i + 1; j < p.cells.length; j++) {
                const a = p.cells[i];
                const b = p.cells[j];

                const locked = now < Math.max(
                    a.mergeAt || 0,
                    b.mergeAt || 0
                );

                if (!locked) continue;

                let dx = b.x - a.x;
                let dy = b.y - a.y;

                let distance = Math.sqrt(dx * dx + dy * dy);

                if (distance < 0.001) {
                    const angle = (i + 1) * 2.399;
                    dx = Math.cos(angle);
                    dy = Math.sin(angle);
                    distance = 1;
                }

                const minimum =
                    cellRadius(a) + cellRadius(b);

                if (distance < minimum) {
                    const overlap = minimum - distance;
                    const nx = dx / distance;
                    const ny = dy / distance;

                    const push = overlap * 0.85;

                    a.x -= nx * push / 2;
                    a.y -= ny * push / 2;

                    b.x += nx * push / 2;
                    b.y += ny * push / 2;
                }
            }
        }
    }
}

io.on("connection", socket => {
    const pos = {
        x: Math.random() * 3000,
        y: Math.random() * 3000
    };

    players[socket.id] = {
        id: socket.id,
        name: "Jugador",
        cells: [{
            x: pos.x,
            y: pos.y,
            mass: 100,
            vx: 0,
            vy: 0,
            mergeAt: 0,
            splitSlowUntil: 0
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

    // DIVIDIRSE CON ESPACIO
    socket.on("split", () => {
        const p = players[socket.id];
        if (!p || p.divisions >= 6) return;

        const oldCells = p.cells.slice();
        let added = 0;

        const now = Date.now();
        const mergeTime = now + 60000;
        const slowTime = now + 1000;

        for (const cell of oldCells) {
            if (p.cells.length >= 64) break;
            if (cell.mass < 2) continue;

            const half = cell.mass / 2;
            cell.mass = half;
            cell.mergeAt = mergeTime;

            // REDUCIR VELOCIDAD DE LAS DOS MITADES
            cell.splitSlowUntil = slowTime;

            const dx = p.target.x - cell.x;
            const dy = p.target.y - cell.y;
            const distance = Math.sqrt(dx * dx + dy * dy) || 1;

            p.cells.push({
                x: cell.x,
                y: cell.y,
                mass: half,

                // IMPULSO LENTO AL DIVIDIR
                vx: (dx / distance) * 2,
                vy: (dy / distance) * 2,

                mergeAt: mergeTime,
                splitSlowUntil: slowTime
            });

            added++;
        }

        if (added > 0) {
            p.divisions++;
        }
    });

    // DISPARAR CON W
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

            const launchDistance = cellRadius(cell) + 13;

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
        food.x += food.vx || 0;
        food.y += food.vy || 0;

        food.vx = (food.vx || 0) * 0.94;
        food.vy = (food.vy || 0) * 0.94;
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

                // DURANTE 1 SEGUNDO DESPUÉS DE DIVIDIR,
                // LAS BOLAS SIGUEN EL CURSOR MÁS DESPACIO
                const movementSpeed =
                    now < (cell.splitSlowUntil || 0)
                        ? speed * 0.45
                        : speed;

                cell.x += (dx / distance) * movementSpeed;
                cell.y += (dy / distance) * movementSpeed;
            }

            cell.x += cell.vx || 0;
            cell.y += cell.vy || 0;

            // FRENADO DEL IMPULSO
            cell.vx = (cell.vx || 0) * 0.92;
            cell.vy = (cell.vy || 0) * 0.92;

            if (Math.abs(cell.vx) < 0.02) cell.vx = 0;
            if (Math.abs(cell.vy) < 0.02) cell.vy = 0;
        }

        // COMER SOLAMENTE LAS BOLITAS DISPARADAS
        for (const cell of p.cells) {
            for (let i = foods.length - 1; i >= 0; i--) {
                const food = foods[i];

                const dx = cell.x - food.x;
                const dy = cell.y - food.y;
                const radius = cellRadius(cell);

                if (dx * dx + dy * dy < radius * radius) {
                    cell.mass += food.mass;
                    foods.splice(i, 1);
                }
            }
        }

        // COLISIONES
        separateCells(p, now);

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

                if (distance < cellRadius(a) + cellRadius(b)) {
                    const totalMass = a.mass + b.mass;

                    a.x = (a.x * a.mass + b.x * b.mass) / totalMass;
                    a.y = (a.y * a.mass + b.y * b.mass) / totalMass;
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
