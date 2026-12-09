const { spawn } = require("child_process");
const http = require("http");
const net = require("net");
const path = require("path");

const SRC_DIR = path.resolve(__dirname, "..", "..", "src");

/**
 * Obtiene un puerto TCP libre asignado por el sistema operativo.
 */
function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(err => (err ? reject(err) : resolve(port)));
    });
  });
}

/**
 * Espera activamente a que un endpoint /health responda HTTP 200 OK.
 */
async function waitForHealth(url, child, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;

  while (Date.now() < deadline) {
    if (child && child.exitCode !== null) {
      throw new Error(`El proceso terminó prematuramente (exitCode=${child.exitCode}) esperando ${url}`);
    }
    try {
      const response = await fetch(url);
      if (response.ok) return;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (err) {
      lastError = err;
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  throw new Error(`Timeout esperando healthcheck en ${url}: ${lastError ? lastError.message : "sin respuesta"}`);
}

/**
 * Detiene un proceso hijo de forma limpia y multiplataforma (Windows / Linux).
 */
function stopProcess(child) {
  return new Promise(resolve => {
    if (!child || child.exitCode !== null || child.killed) {
      return resolve();
    }

    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch (_err) {
        // Ignorar si ya finalizó
      }
      resolve();
    }, 3_000);

    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });

    try {
      child.kill("SIGTERM");
    } catch (_err) {
      clearTimeout(timer);
      resolve();
    }
  });
}

/**
 * Inicia un servicio Node de Reserva360 aislado en su propio puerto.
 */
async function spawnService(scriptName, envOverrides, healthUrl) {
  const scriptPath = path.join(SRC_DIR, scriptName);
  const child = spawn(process.execPath, [scriptPath], {
    env: { ...process.env, ...envOverrides },
    stdio: ["ignore", "pipe", "pipe"]
  });

  let stderr = "";
  child.stderr.on("data", chunk => {
    stderr += chunk.toString();
  });

  try {
    await waitForHealth(healthUrl, child);
  } catch (err) {
    await stopProcess(child);
    throw new Error(`${err.message}${stderr ? `\nSTDERR:\n${stderr}` : ""}`);
  }

  return {
    child,
    stop: () => stopProcess(child)
  };
}

async function startInventory(options = {}) {
  const port = options.port || (await getFreePort());
  const url = `http://127.0.0.1:${port}`;
  const proc = await spawnService(
    "inventory.js",
    { INVENTORY_PORT: String(port) },
    `${url}/health`
  );
  return { port, url, ...proc };
}

async function startBooking(options = {}) {
  const port = options.port || (await getFreePort());
  const inventoryUrl = options.inventoryUrl;
  if (!inventoryUrl) {
    throw new Error("startBooking requiere options.inventoryUrl");
  }
  const url = `http://127.0.0.1:${port}`;
  const proc = await spawnService(
    "booking.js",
    { BOOKING_PORT: String(port), INVENTORY_URL: inventoryUrl },
    `${url}/health`
  );
  return { port, url, inventoryUrl, ...proc };
}

async function startGateway(options = {}) {
  const port = options.port || (await getFreePort());
  const { inventoryUrl, bookingUrl } = options;
  if (!inventoryUrl || !bookingUrl) {
    throw new Error("startGateway requiere inventoryUrl y bookingUrl");
  }
  const url = `http://127.0.0.1:${port}`;
  const proc = await spawnService(
    "gateway.js",
    {
      PORT: String(port),
      INVENTORY_URL: inventoryUrl,
      BOOKING_URL: bookingUrl
    },
    `${url}/api/health`
  );
  return { port, url, inventoryUrl, bookingUrl, ...proc };
}

/**
 * Levanta Inventory API + Booking API frescos en memoria para pruebas de integración aisladas.
 */
async function startBookingAndInventory() {
  const inventory = await startInventory();
  try {
    const booking = await startBooking({ inventoryUrl: inventory.url });
    return {
      inventory,
      booking,
      inventoryUrl: inventory.url,
      bookingUrl: booking.url,
      stop: async () => {
        await booking.stop();
        await inventory.stop();
      }
    };
  } catch (err) {
    await inventory.stop();
    throw err;
  }
}

/**
 * Levanta los 3 servicios frescos en memoria para pruebas UI E2E completamente aisladas.
 */
async function startFullStack() {
  const inventory = await startInventory();
  let booking;
  try {
    booking = await startBooking({ inventoryUrl: inventory.url });
    const gateway = await startGateway({
      inventoryUrl: inventory.url,
      bookingUrl: booking.url
    });
    return {
      inventory,
      booking,
      gateway,
      inventoryUrl: inventory.url,
      bookingUrl: booking.url,
      gatewayUrl: gateway.url,
      stop: async () => {
        await gateway.stop();
        await booking.stop();
        await inventory.stop();
      }
    };
  } catch (err) {
    if (booking) await booking.stop();
    await inventory.stop();
    throw err;
  }
}

/**
 * Servidor HTTP espía para comprobar cuántas solicitudes recibe el upstream (p. ej. 0 llamadas en errores 400).
 */
async function startSpyServer(customResponder) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let rawBody = "";
    req.on("data", chunk => {
      rawBody += chunk.toString();
    });
    req.on("end", () => {
      requests.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: rawBody
      });
      if (typeof customResponder === "function") {
        return customResponder(req, res);
      }
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { code: "UNEXPECTED_CALL", message: "No debía invocarse" } }));
    });
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = server.address();
  return {
    port,
    url: `http://127.0.0.1:${port}`,
    requests,
    stop: () =>
      new Promise(resolve => {
        server.close(() => resolve());
      })
  };
}

/**
 * Proxy local reiniciable para verificación de proveedor Pact:
 * permite restablecer el estado en memoria de Inventory API antes de cada interacción (stateHandlers).
 */
async function startResettableInventoryProxy() {
  let currentInventory = await startInventory();

  const proxyServer = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) {
        chunks.push(chunk);
      }
      const bodyBuffer = Buffer.concat(chunks);
      const targetUrl = `${currentInventory.url}${req.url}`;

      const hopByHopHeaders = new Set([
        "host",
        "connection",
        "keep-alive",
        "transfer-encoding",
        "content-length",
        "te",
        "trailer",
        "upgrade"
      ]);
      const headers = {};
      for (const [key, value] of Object.entries(req.headers)) {
        if (!hopByHopHeaders.has(key.toLowerCase()) && value !== undefined) {
          headers[key] = value;
        }
      }

      const fetchOptions = {
        method: req.method,
        headers
      };
      if (!["GET", "HEAD"].includes(req.method) && bodyBuffer.length > 0) {
        fetchOptions.body = bodyBuffer;
      }

      const upstream = await fetch(targetUrl, fetchOptions);
      const responseText = await upstream.text();
      res.writeHead(upstream.status, {
        "Content-Type": upstream.headers.get("content-type") || "application/json"
      });
      res.end(responseText);
    } catch (err) {
      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { code: "PROXY_ERROR", message: err.message } }));
    }
  });

  await new Promise((resolve, reject) => {
    proxyServer.once("error", reject);
    proxyServer.listen(0, "127.0.0.1", resolve);
  });

  const { port } = proxyServer.address();

  return {
    port,
    url: `http://127.0.0.1:${port}`,
    reset: async () => {
      const previous = currentInventory;
      currentInventory = await startInventory();
      await previous.stop();
    },
    stop: async () => {
      await new Promise(resolve => proxyServer.close(() => resolve()));
      await currentInventory.stop();
    }
  };
}

/**
 * Proxy HTTP con inyección de fallos controlada ("pass", "500", "down")
 * para pruebas de resiliencia y recuperación ante fallos transitorios de upstream.
 */
async function startFaultInjectableProxy(targetUrl) {
  let mode = "pass";
  const sockets = new Set();

  const server = http.createServer(async (req, res) => {
    if (mode === "down") {
      res.destroy();
      return;
    }

    if (mode === "500") {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          error: {
            code: "INVENTORY_INTERNAL_ERROR",
            message: "Fallo transitorio simulado"
          }
        })
      );
      return;
    }

    try {
      const chunks = [];
      for await (const chunk of req) {
        chunks.push(chunk);
      }
      const bodyBuffer = Buffer.concat(chunks);

      const hopByHopHeaders = new Set([
        "host",
        "connection",
        "keep-alive",
        "transfer-encoding",
        "content-length",
        "te",
        "trailer",
        "upgrade"
      ]);
      const headers = {};
      for (const [key, value] of Object.entries(req.headers)) {
        if (!hopByHopHeaders.has(key.toLowerCase()) && value !== undefined) {
          headers[key] = value;
        }
      }

      const fetchOptions = {
        method: req.method,
        headers
      };
      if (!["GET", "HEAD"].includes(req.method) && bodyBuffer.length > 0) {
        fetchOptions.body = bodyBuffer;
      }

      const upstream = await fetch(`${targetUrl}${req.url}`, fetchOptions);
      const responseText = await upstream.text();
      res.writeHead(upstream.status, {
        "Content-Type": upstream.headers.get("content-type") || "application/json"
      });
      res.end(responseText);
    } catch (err) {
      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { code: "PROXY_ERROR", message: err.message } }));
    }
  });

  server.on("connection", socket => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = server.address();
  return {
    port,
    url: `http://127.0.0.1:${port}`,
    setMode: nextMode => {
      if (!["pass", "500", "down"].includes(nextMode)) {
        throw new Error(`Modo de proxy inválido: ${nextMode}`);
      }
      mode = nextMode;
    },
    stop: () =>
      new Promise(resolve => {
        for (const socket of sockets) {
          socket.destroy();
        }
        server.close(() => resolve());
      })
  };
}

module.exports = {
  getFreePort,
  startInventory,
  startBooking,
  startGateway,
  startBookingAndInventory,
  startFullStack,
  startSpyServer,
  startResettableInventoryProxy,
  startFaultInjectableProxy
};
