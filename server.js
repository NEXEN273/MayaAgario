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
            vy: 0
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
        if (!players[socket.id]) return;
        players[socket.id].name = String(name).slice(0, 15);
        io.emit("playerUpdated", players[socket.id]);
    });

    socket.on("move", target => {
        const p = players[socket.id];
        if (!p) return;

        p.target = {
            x: Number(target.x) || 0,
            y: Number(target.y) || 0
        };
    });

    socket.on("split", () => {
        const p = players[socket.id];
        if (!p || p.divisions >= 6) return;

        const oldCells = p.cells.slice();
        let added = 0;

        for (const cell of oldCells) {
            if (p.cells.length >= 64) break;
            if (cell.mass < 20) continue;

            const half = cell.mass / 2;
            cell.mass = half;

            const dx = p.target.x - cell.x;
            const dy = p.target.y - cell.y;
            const distance = Math.sqrt(dx * dx + dy * dy) || 1;

            p.cells.push({
                x: cell.x,
                y: cell.y,
                mass: half,
                vx: (dx / distance) * 18,
                vy: (dy / distance) * 18
            });

            added++;
        }

        if (added > 0) {
            p.divisions++;
        }
    });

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

            foods.push({
                id: Math.random().toString(36).slice(2),
                x: cell.x + (dx / distance) * 35,
                y: cell.y + (dy / distance) * 35,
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

setInterval(() => {
    for (const id in players) {
        const p = players[id];

        for (const cell of p.cells) {
            const dx = p.target.x - cell.x;
            const dy = p.target.y - cell.y;
            const distance = Math.sqrt(dx * dx + dy * dy);

            if (distance > 5) {
                const speed = Math.max(1.5, 5 - Math.sqrt(cell.mass) * 0.08);
                cell.x += (dx / distance) * speed;
                cell.y += (dy / distance) * speed;
            }

            cell.x += cell.vx || 0;
            cell.y += cell.vy || 0;
            cell.vx = (cell.vx || 0) * 0.90;
            cell.vy = (cell.vy || 0) * 0.90;
        }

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
    }

    io.emit("gameState", {
        players,
        foods
    });
}, 50);

server.listen(PORT, () => {
    console.log("MayaAgario funcionando en el puerto " + PORT);
});
