const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const PORT = process.env.PORT || 3000;

let players = {};

function randomPosition() {
    return {
        x: Math.random() * 3000,
        y: Math.random() * 3000
    };
}

io.on("connection", (socket) => {
    const pos = randomPosition();

    players[socket.id] = {
        id: socket.id,
        x: pos.x,
        y: pos.y,
        mass: 30,
        name: "Jugador"
    };

    socket.emit("currentPlayers", players);
    socket.broadcast.emit("newPlayer", players[socket.id]);

    socket.on("playerMovement", (data) => {
        if (!players[socket.id]) return;

        players[socket.id].x = data.x;
        players[socket.id].y = data.y;

        socket.broadcast.emit("playerMoved", players[socket.id]);
    });

    socket.on("setName", (name) => {
        if (players[socket.id]) {
            players[socket.id].name = String(name).slice(0, 15);
            io.emit("playerMoved", players[socket.id]);
        }
    });

    socket.on("disconnect", () => {
        delete players[socket.id];
        io.emit("playerDisconnected", socket.id);
    });
});

server.listen(PORT, () => {
    console.log("MayaAgario funcionando en el puerto " + PORT);
});
