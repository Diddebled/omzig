<img src="assets/icon.png" width="84" height="76" alt="" style="image-rendering: pixelated">

# Omzig

Created in [T3 Code](https://t3.codes).

## Setup

1. `nub install`
2. Connect the AI: run `scripts/setup-deepseek.sh`. It walks you through making a DeepSeek account and key, checks the key, writes it to `.env`, sends one test request and restarts Omzig. To use Ollama instead, see `.env.example`.
3. `nub run dev`, then open http://localhost:3000. Phones on the same Wi-Fi use this computer's address.

## Network and HTTPS

HTTP is the default for simple local development and LAN setup. It is **not encrypted**: profile tokens, admin credentials and study data can be observed on an untrusted network. Do not expose the default HTTP service to the Internet.

For direct HTTPS, obtain a certificate and key trusted by each device (including phones), for the hostname or IP used to join. Set both `OMZIG_TLS_CERT` and `OMZIG_TLS_KEY` in `.env`, then restart. Open the printed HTTPS address; multiplayer automatically uses WSS. Do not bypass certificate errors. For a local CA, install its root certificate only on your own trusted devices. The certificate must cover the name in the join URL. Never distribute the private key.

Alternatively, run a trusted HTTPS reverse proxy (for example Caddy or nginx) forwarding normal HTTP and WebSocket upgrades to Omzig on loopback. Set `OMZIG_BIND_HOST=127.0.0.1` and `OMZIG_PUBLIC_ORIGIN=https://your-valid-hostname` to generate matching join QR codes. The proxy must preserve the incoming Host or use the configured public origin; configure access restrictions as needed. Omzig's existing IP-based AI limits see the proxy IP in this setup, not the individual client IP. Do not blindly trust forwarded IP headers.

Switching from HTTP to HTTPS changes the browser's storage origin. Existing profiles are still in the server database; use each profile's recovery code to restore it on the new origin. Record those codes before switching.

For normal hosting, run the production build rather than Vite's development server. Fingerprinted production assets are cached for a year, private API data is not cached, and the server reuses connections. Live games suppress unchanged snapshots, detect dead sockets using ping/pong, bound slow-client queues, and reconnect with jitter. These measures do not change the server-authoritative game timer or eliminate ordinary Wi-Fi latency. A reverse proxy can also serve gzip/Brotli and HTTP/2 for static assets.
