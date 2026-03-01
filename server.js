/**
 * Serveur de session WhatsApp - 100% indépendant du bot
 * Génère une session via QR ou code d'appairage
 * Envoie la session en PM + affiche sur le site
 */
const fs = require("fs");
const path = require("path");
const express = require("express");
const { useMultiFileAuthState, makeWASocket, Browsers } = require("@whiskeysockets/baileys");
const qrcode = require("qrcode");
const pino = require("pino");

const SESSION_DIR = path.join(__dirname, "Sessions");
const PORT = process.env.SESSION_PORT || 3999;

if (!fs.existsSync(SESSION_DIR)) {
  fs.mkdirSync(SESSION_DIR, { recursive: true });
}

const app = express();
app.use(express.json());
app.use(express.static(__dirname));

let sock = null;
let pairingPhone = null;
let globalQr = null;
let globalSession = null;

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/qr", async (req, res) => {
  try {
    if (!globalQr) {
      return res.status(404).json({ error: "QR non disponible" });
    }
    const buf = await qrcode.toBuffer(globalQr);
    res.type("png").end(buf);
  } catch (e) {
    res.status(500).json({ error: String(e.message) });
  }
});

app.get("/api/status", (req, res) => {
  res.json({
    connected: !!sock?.user,
    qr: !!globalQr,
    pairingPhone,
    session: globalSession
  });
});

app.post("/api/pairing-code", async (req, res) => {
  try {
    const phone = (req.body?.phone || "").replace(/\D/g, "");
    if (!phone || phone.length < 10) {
      return res.json({ error: "Numéro invalide (ex: 237651234567)" });
    }
    if (!sock?.requestPairingCode) {
      return res.json({ error: "Connexion non prête" });
    }
    pairingPhone = phone + "@s.whatsapp.net";
    const code = await sock.requestPairingCode(phone);
    return res.json({ success: true, code });
  } catch (e) {
    return res.json({ error: String(e.message) });
  }
});

async function startSession() {
  const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);
  sock = makeWASocket({
    auth: state,
    printQRInTerminal: false,
    logger: pino({ level: "silent" }),
    browser: Browsers.macOS("Chrome"),
    syncFullHistory: false,
    connectTimeoutMs: 60000
  });

  sock.ev.on("connection.update", async (update) => {
    const { connection, qr: qrData, lastDisconnect } = update;
    if (qrData) globalQr = qrData;
    if (connection === "close") {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      if (statusCode === 515) {
        console.log("\n⚠️ Restart requis (515). Reconnexion dans 3s...\n");
        try { sock?.end?.(); } catch (_) {}
        sock = null;
        globalQr = null;
        globalSession = null;
        setTimeout(() => startSession(), 3000);
        return;
      }
      if (statusCode === 500 || statusCode === 401 || statusCode === 403 || statusCode === 405) {
        console.log("\n⚠️ Connexion refusée (code", statusCode, "). Suppression des credentials et régénération du QR...\n");
        try { sock?.end?.(); } catch (_) {}
        try {
          const files = fs.readdirSync(SESSION_DIR);
          for (const f of files) fs.unlinkSync(path.join(SESSION_DIR, f));
        } catch (_) {}
        sock = null;
        globalQr = null;
        setTimeout(() => startSession(), 2000);
      }
      return;
    }
    if (connection === "open") {
      globalQr = null;
      const userJid = sock.user?.id;
      const targetJid = pairingPhone || userJid;
      if (!targetJid) return;

      try {
        await new Promise(r => setTimeout(r, 3000));
        let sessionB64;
        const credsPath = path.join(SESSION_DIR, "creds.json");
        if (fs.existsSync(credsPath)) {
          const creds = fs.readFileSync(credsPath, "utf8");
          sessionB64 = Buffer.from(creds, "utf8").toString("base64");
        } else if (sock.authState?.creds) {
          sessionB64 = Buffer.from(JSON.stringify(sock.authState.creds), "utf8").toString("base64");
        } else {
          return;
        }
        if (sessionB64) {
          globalSession = sessionB64;
          const jid = targetJid.includes("@") ? targetJid : targetJid + "@s.whatsapp.net";
          await sock.sendMessage(jid, {
            text: "*Session KERM Bot*\n\nMettez la session (message suivant) dans l'espace réservé de `const SESSION_GENEREE` dans config.js"
          });
          await sock.sendMessage(jid, { text: sessionB64 });
          console.log("Session envoyée en PM à", jid);
        }
        pairingPhone = null;
      } catch (e) {
        console.error("Erreur envoi session:", e);
      }
    }
  });
  sock.ev.on("creds.update", saveCreds);
}

startSession().catch(console.error);

app.listen(PORT, () => {
  console.log(`\nSession Serveur: http://localhost:${PORT}`);
  console.log("Connectez via QR ou code d'appairage, puis recevez la session en PM.\n");
});
