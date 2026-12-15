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

let nextCellId = 1;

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

// BUSCAR SI DOS BOLAS PUEDEN FUSIONARSE
function findMergePair(player, idA, idB) {
    return player.mergePairs.find(pair =>
        (pair.a === idA && pair.b === idB) ||
        (pair.a === idB && pair.b === idA)
    );
}

// TRANSFERIR LOS VÍNCULOS DE FUSIÓN
function transferMergePairs(player, keepId, removeId) {

    const transferred = [];

    for (const pair of player.mergePairs) {

        let a = pair.a;
        let b = pair.b;

        if (a === removeId) a = keepId;
        if (b === removeId) b = keepId;

        if (a === b) continue;

        const existing = transferred.find(p =>
            (p.a === a && p.b === b) ||
            (p.a === b && p.b === a)
        );

        if (existing) {
            existing.at = Math.max(existing.at, pair.at);
        } else {
            transferred.push({
                a,
                b,
                at: pair.at
            });
        }
    }

    player.mergePairs = transferred;
}

for (let i = 0; i < 1200; i++) {
    foods.push(createFood());
}

io.on("connection", socket => {

    const p = randomPosition();

    const initialCellId = nextCellId++;

    players[socket.id] = {
        id: socket.id,
        name: "Jugador",
        color: `hsl(${Math.random() * 360},75%,55%)`,

        cells: [{
            id: initialCellId,
            x: p.x,
            y: p.y,
            mass: 100,
            vx: 0,
            vy: 0
        }],

        mergePairs: [],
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

    // DIVIDIR CON ESPACIO HASTA 6 BOLAS
    socket.on("split", () => {

        const player = players[socket.id];
        if (!player) return;

        if (player.cells.length >= MAX_CELLS) return;

        const newCells = [];
        const now = Date.now();

        for (const cell of player.cells) {

            if (
                player.cells.length + newCells.length >= MAX_CELLS
            ) {
                break;
            }

            if (cell.mass < 25) continue;

            const angle = Math.atan2(
                player.target.y - cell.y,
                player.target.x - cell.x
            );

            const newMass = cell.mass / 2;

            cell.mass = newMass;

            const newId = nextCellId++;

            // CADA DIVISIÓN TIENE SU PROPIO TIEMPO
            player.mergePairs.push({
                a: cell.id,
                b: newId,
                at: now + MERGE_TIME
            });

            newCells.push({
                id: newId,
                x: cell.x + Math.cos(angle) * radius(newMass) * 2,
                y: cell.y + Math.sin(angle) * radius(newMass) * 2,
                mass: newMass,
                vx: Math.cos(angle) * 18,
                vy: Math.sin(angle) * 18
            });
        }

        player.cells.push(...newCells);
    });

    // EXPULSAR MASA CON W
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

            cell.mass -= 12;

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

        // COLISIONES Y FUSIONES INDIVIDUALES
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

                const minDistance =
                    radius(a.mass) + radius(b.mass);

                // BUSCAR EL TIEMPO DE FUSIÓN DE ESTA PAREJA
                const mergePair = findMergePair(
                    player,
                    a.id,
                    b.id
                );

                // FUSIONAR SOLAMENTE ESTA PAREJA
                if (
                    mergePair &&
                    now >= mergePair.at &&
                    distance <= minDistance + 8
                ) {

                    a.mass += b.mass;

                    // CONSERVAR LOS TIEMPOS DE LAS OTRAS DIVISIONES
                    transferMergePairs(
                        player,
                        a.id,
                        b.id
                    );

                    player.cells.splice(j, 1);
                    j--;

                    continue;
                }

                // EVITAR QUE LAS BOLAS SE ATRAVIESEN
                if (distance < minDistance) {

                    const overlap = minDistance - distance;

                    const nx = dx / distance;
                    const ny = dy / distance;

                    a.x -= nx * overlap / 2;
                    a.y -= ny * overlap / 2;

                    b.x += nx * overlap / 2;
                    b.y += ny * overlap / 2;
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

                if (ball.owner === id) continue;

                const dx = cell.x - ball.x;
                const dy = cell.y - ball.y;

                if (
                    cell.mass > ball.mass * 1.2 &&
                    Math.sqrt(dx * dx + dy * dy) <
                    radius(cell.mass)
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

    // ENVIAR ESTADO A TODOS LOS JUGADORES
    io.emit("gameState", {
        players,
        foods,
        ejected
    });

}, 1000 / 30);

server.listen(PORT, () => {
    console.log("MayaAgario funcionando en el puerto " + PORT);
});
