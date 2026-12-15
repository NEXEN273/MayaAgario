// DIVISIÓN TIPO AGAR.IO
socket.on("split", () => {

    const player = players[socket.id];
    if (!player) return;

    if (player.cells.length >= MAX_CELLS) return;

    const now = Date.now();

    // Guardar las bolas que existían antes de esta pulsación
    const originalCells = [...player.cells];

    // Dividir primero las bolas más grandes
    originalCells.sort((a, b) => b.mass - a.mass);

    for (const cell of originalCells) {

        if (player.cells.length >= MAX_CELLS) break;

        if (!player.cells.includes(cell)) continue;

        if (cell.mass < 20) continue;

        const angle = Math.atan2(
            player.target.y - cell.y,
            player.target.x - cell.x
        );

        const newMass = cell.mass / 2;
        const newRadius = radius(newMass);

        // Dividir la masa en dos partes iguales
        cell.mass = newMass;

        cell.mergeAt = now + MERGE_TIME;

        // Crear la nueva bola
        const newCell = {
            x: cell.x,
            y: cell.y,
            mass: newMass,

            vx: Math.cos(angle) * 28,
            vy: Math.sin(angle) * 28,

            mergeAt: now + MERGE_TIME
        };

        // Separar la nueva bola
        newCell.x += Math.cos(angle) * newRadius;
        newCell.y += Math.sin(angle) * newRadius;

        player.cells.push(newCell);
    }
});
Con esto, cada pulsación de ESPACIO divide todas las bolas que puedan dividirse, como en Agar.io, hasta alcanzar tus 6 bolas.

No cambies el HTML ni las demás funciones todavía. Primero prueba esta división.

paseme el codigo ya corregido
Aquí tienes el server.js completo corregido para que la división se comporte más parecido al Agar.io original.
- ESPACIO divide las bolas disponibles.
- La división reparte la masa en dos mitades iguales.
- Las nuevas bolas salen disparadas hacia el mouse.
- Puedes dividirte hasta tener 6 bolas.
- Cada división tiene sus propios 10 segundos para fusionarse.
- Se conserva W, la comida, el movimiento y el multijugador.
Reemplaza todo tu archivo server.js por este código:
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const PORT = process.env.PORT || 10000;

const MAP_SIZE = 6000;
const MAX_CELLS = 6;
const MERGE_TIME = 10000;

let players = {};
let foods = [];
let ejected = [];

function randomPosition() {
    return {
        x: Math.random() * MAP_SIZE,
        y: Math.random() * MAP_SIZE
    };
}

function radius(mass) {
    return Math.sqrt(mass) * 4;
}

function createFood() {
    const p = randomPosition();

    return {
        x: p.x,
        y: p.y,
        mass: 1,
        radius: 5,
        color: `hsl(${Math.random() * 360},80%,60%)`
    };
}

for (let i = 0; i < 1200; i++) {
    foods.push(createFood());
}

io.on("connection", socket => {

    const p = randomPosition();

    players[socket.id] = {
        id: socket.id,
        name: "Jugador",
        color: `hsl(${Math.random() * 360},75%,55%)`,
        cells: [{
            x: p.x,
            y: p.y,
            mass: 100,
            vx: 0,
            vy: 0,
            mergeAt: 0
        }],
        target: p
    };

    socket.emit("currentPlayers", players);
    socket.broadcast.emit("newPlayer", players[socket.id]);

    socket.on("setName", name => {
        if (!players[socket.id]) return;

        players[socket.id].name =
            String(name).slice(0, 18) || "Jugador";
    });

    // MOVIMIENTO
    socket.on("playerMovement", target => {

        const player = players[socket.id];
        if (!player) return;

        if (
            !target ||
            !Number.isFinite(target.x) ||
            !Number.isFinite(target.y)
        ) return;

        player.target = {
            x: Math.max(0, Math.min(MAP_SIZE, target.x)),
            y: Math.max(0, Math.min(MAP_SIZE, target.y))
        };
    });

    // DIVISIÓN TIPO AGAR.IO
    socket.on("split", () => {

        const player = players[socket.id];
        if (!player) return;

        if (player.cells.length >= MAX_CELLS) return;

        const now = Date.now();

        const originalCells = [...player.cells];

        // Dividir primero las bolas más grandes
        originalCells.sort((a, b) => b.mass - a.mass);

        for (const cell of originalCells) {

            if (player.cells.length >= MAX_CELLS) break;

            if (!player.cells.includes(cell)) continue;

            if (cell.mass < 20) continue;

            const angle = Math.atan2(
                player.target.y - cell.y,
                player.target.x - cell.x
            );

            const newMass = cell.mass / 2;
            const newRadius = radius(newMass);

            // Dividir masa
            cell.mass = newMass;
            cell.mergeAt = now + MERGE_TIME;

            // Crear nueva bola
            const newCell = {
                x: cell.x + Math.cos(angle) * newRadius,
                y: cell.y + Math.sin(angle) * newRadius,
                mass: newMass,
                vx: Math.cos(angle) * 28,
                vy: Math.sin(angle) * 28,
                mergeAt: now + MERGE_TIME
            };

            player.cells.push(newCell);
        }
    });

    // EXPULSAR BOLITAS CON W
    socket.on("ejectMass", () => {

        const player = players[socket.id];
        if (!player) return;

        const now = Date.now();

        if (!player.lastEject) player.lastEject = 0;
        if (now - player.lastEject < 120) return;

        player.lastEject = now;

        for (const cell of player.cells) {

            if (cell.mass < 35) continue;

            const angle = Math.atan2(
                player.target.y - cell.y,
                player.target.x - cell.x
            );

            ejected.push({
                x: cell.x + Math.cos(angle) * radius(cell.mass) * 2,
                y: cell.y + Math.sin(angle) * radius(cell.mass) * 2,
                vx: Math.cos(angle) * 14,
                vy: Math.sin(angle) * 14,
                mass: 12,
                color: player.color,
                owner: socket.id,
                born: now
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

    for (const id in players) {

        const player = players[id];

        // MOVIMIENTO DE LAS BOLAS
        for (const cell of player.cells) {

            const dx = player.target.x - cell.x;
            const dy = player.target.y - cell.y;

            const distance = Math.sqrt(dx * dx + dy * dy);

            const speed = Math.max(
                2.2,
                7 - Math.sqrt(cell.mass) * 0.12
            );

            if (distance > 2) {

                cell.x += (dx / distance) * speed;
                cell.y += (dy / distance) * speed;
            }

            cell.x += cell.vx;
            cell.y += cell.vy;

            cell.vx *= 0.82;
            cell.vy *= 0.82;

            cell.x = Math.max(0, Math.min(MAP_SIZE, cell.x));
            cell.y = Math.max(0, Math.min(MAP_SIZE, cell.y));
        }

        // EVITAR QUE LAS BOLAS SE ATRAVIESEN
        // Y FUSIONAR DESPUÉS DE 10 SEGUNDOS
        for (let i = 0; i < player.cells.length; i++) {

            for (let j = i + 1; j < player.cells.length; j++) {

                const a = player.cells[i];
                const b = player.cells[j];

                let dx = b.x - a.x;
                let dy = b.y - a.y;

                let distance = Math.sqrt(dx * dx + dy * dy);

                if (distance === 0) {
                    dx = 1;
                    dy = 0;
                    distance = 1;
                }

                const minDistance = radius(a.mass) + radius(b.mass);

                if (distance < minDistance) {

                    const overlap = minDistance - distance;

                    const nx = dx / distance;
                    const ny = dy / distance;

                    a.x -= nx * overlap / 2;
                    a.y -= ny * overlap / 2;

                    b.x += nx * overlap / 2;
                    b.y += ny * overlap / 2;
                }

                // FUSIÓN LENTA
                if (
                    now >= a.mergeAt &&
                    now >= b.mergeAt &&
                    distance < minDistance * 2.5
                ) {

                    const nx = dx / distance;
                    const ny = dy / distance;

                    const mergeSpeed = 0.5;

                    a.x += nx * mergeSpeed;
                    a.y += ny * mergeSpeed;

                    b.x -= nx * mergeSpeed;
                    b.y -= ny * mergeSpeed;

                    if (distance <= minDistance + 1) {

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

                        player.cells.splice(j, 1);
                        j--;
                    }
                }
            }
        }

        // COMER COMIDA
        for (const cell of player.cells) {

            for (let i = foods.length - 1; i >= 0; i--) {

                const food = foods[i];

                const dx = cell.x - food.x;
                const dy = cell.y - food.y;

                if (
                    Math.sqrt(dx * dx + dy * dy) <
                    radius(cell.mass) + food.radius
                ) {

                    cell.mass += food.mass;
                    foods.splice(i, 1);
                }
            }
        }

        // COMER BOLITAS EXPULSADAS
        for (const cell of player.cells) {

            for (let i = ejected.length - 1; i >= 0; i--) {

                const ball = ejected[i];

                const dx = cell.x - ball.x;
                const dy = cell.y - ball.y;

                if (
                    cell.mass > ball.mass * 1.2 &&
                    Math.sqrt(dx * dx + dy * dy) <
                    radius(cell.mass) + 5
                ) {

                    cell.mass += ball.mass;
                    ejected.splice(i, 1);
                }
            }
        }
    }

    // MOVIMIENTO DE BOLITAS EXPULSADAS
    for (const ball of ejected) {

        ball.x += ball.vx;
        ball.y += ball.vy;

        ball.vx *= 0.94;
        ball.vy *= 0.94;
    }

    // REPONER COMIDA
    while (foods.length < 1200) {
        foods.push(createFood());
    }

    if (ejected.length > 500) {
        ejected.splice(0, ejected.length - 500);
    }

    // ENVIAR ESTADO
    io.emit("gameState", {
        players,
        foods,
        ejected
    });

}, 1000 / 30);

server.listen(PORT, () => {
    console.log("MayaAgario funcionando en el puerto " + PORT);
});
