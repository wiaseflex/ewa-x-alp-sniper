"use strict";

const tls = require("tls");
const WebSocket = require("ws");
const fs = require("fs");

const config = {
    i: "",
    wanna: ""
};

let mfaToken = "";
let vanity = null;
const guilds = new Map();
const ownGuildVanities = new Set();
let lastSeq = null;
let hbInterval = null;

const sockets = [];

function createSocket() {
    const socket = tls.connect({
        host: "canary.discord.com",
        port: 443,
        servername: "canary.discord.com",
        minVersion: "TLSv1.3",
        rejectUnauthorized: false,
        noDelay: true,
        keepAlive: true
    });

    socket.on("data", (data) => {
        const str = data.toString();
        if (str.includes('"code"') || str.includes('"message"')) {
            try {
                const matches = str.match(/\{[^{}]*\}/g);
                if (matches) {
                    const response = JSON.parse(matches[0]);
                    console.log(`resp: ${JSON.stringify(response)}`);
                }
            } catch {}
        }
    });

    socket.on("error", (err) => {
        console.log(`socket error: ${err.message}`);
        const index = sockets.indexOf(socket);
        if (index !== -1) {
            setTimeout(() => {
                sockets[index] = createSocket();
            }, 1000);
        }
    });

    socket.on("end", () => {
        const index = sockets.indexOf(socket);
        if (index !== -1) sockets[index] = createSocket();
    });

    return socket;
}

function snipeVanity(code) {
    if (!mfaToken) return;
    
    vanity = code;
    console.log(`cekiyom santo: ${code}`);

    const payload = JSON.stringify({ code });
    const request = [
        `PATCH /api/v10/guilds/${config.wanna}/vanity-url HTTP/1.1`,
        `Host: canary.discord.com`,
        `Authorization: ${config.i}`,
        `X-Discord-MFA-Authorization: ${mfaToken}`,
        `X-Super-Properties: eyJicm93c2VyIjoiQ2hyb21lIiwiYnJvd3Nlcl91c2VyX2FnZW50IjoiQ2hyb21lIiwiY2xpZW50X2J1aWxkX251bWJlciI6MzU1NjI0fQ==`,
        `Content-Type: application/json`,
        `Content-Length: ${Buffer.byteLength(payload)}`,
        `User-Agent: Mozilla/5.0`,
        ``,
        payload
    ].join("\r\n");

    sockets.forEach(socket => {
        if (socket && socket.writable) {
            for (let i = 0; i < 1; i++) {
                socket.write(request);
            }
        }
    });
}

function connectGateway() {
    console.log("gateway baglaniyor...");
    const ws = new WebSocket("wss://gateway.discord.gg/?v=10&encoding=json", {
        headers: { "Authorization": config.i },
        perMessageDeflate: false
    });

    ws.on("open", () => {
        console.log("gateway acildi, auth gonderiliyor...");
        ws.send(JSON.stringify({
            op: 2,
            d: {
                token: config.i,
                intents: 1,
                properties: { os: "linux", browser: "firefox", device: "morfia" }
            }
        }));
    });

    ws.on("message", (data) => {
        const p = JSON.parse(data);
        console.log(`gateway mesaj: op=${p.op} t=${p.t}`);
        
        if (p.s) lastSeq = p.s;

        if (p.op === 10) {
            console.log("heartbeat baslatiliyor...");
            clearInterval(hbInterval);
            hbInterval = setInterval(() => {
                if (ws.readyState === 1) {
                    ws.send(JSON.stringify({ op: 1, d: lastSeq }));
                }
            }, p.d.heartbeat_interval);
        }

        if (p.t === "READY") {
            console.log("ready geldi, guilds yukleniyor...");
            guilds.clear();
            ownGuildVanities.clear();
            p.d.guilds.forEach(g => {
                if (g.vanity_url_code) {
                    guilds.set(g.id, g.vanity_url_code);
                    if (g.id === config.wanna) {
                        ownGuildVanities.add(g.vanity_url_code);
                    }
                }
            });
            console.log(`cached ${guilds.size} vanities`);
        }

        if (p.t === "GUILD_UPDATE") {
            const id = p.d.id;
            const old = guilds.get(id);
            const now = p.d.vanity_url_code;
            
            console.log(`guild update: ${id} | old: ${old} | new: ${now}`);
            console.log(`mfa token: ${mfaToken ? 'var' : 'yok'}`);

            if (old && old !== now) {
                snipeVanity(old);
            }

            if (now) guilds.set(id, now);
            else guilds.delete(id);
        }
    });

    ws.on("close", (code, reason) => {
        console.log(`gateway kapandi: ${code} ${reason}`);
        clearInterval(hbInterval);
        setTimeout(connectGateway, 1000);
    });

    ws.on("error", (err) => {
        console.log(`gateway error: ${err.message}`);
        ws.close();
    });
}

function loadMfa() {
    try {
        const data = fs.readFileSync("mfa_token.txt", "utf8").trim();
        if (data !== mfaToken) {
            mfaToken = data;
            console.log("multi factor account gectim knk.");
        }
    } catch (e) {
        console.log("mfa token bulunamadi");
    }
}

async function init() {
    for (let i = 0; i < 3; i++) {
        sockets[i] = createSocket();
        await new Promise(r => setTimeout(r, 100));
    }

    loadMfa();
    setInterval(loadMfa, 60000);

    connectGateway();

    console.log("i wanna be yours");
}

process.on("uncaughtException", (err) => {
    console.log(`uncaught: ${err.message}`);
});
process.on("unhandledRejection", (err) => {
    console.log(`rejection: ${err.message}`);
});

init();
