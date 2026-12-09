#!/usr/bin/env python3
"""Harness «como humano» de Abyss Glow (Fase B, hilo 202612091908).

Juega el pinball automatizado con OJOS y MANOS, como lo haría una persona:

  OJOS   capturas JPEG en los momentos clave: inicio, tras el lanzamiento,
         en juego y tras el drenaje.
  MANOS  teclado y ratón REALES vía Playwright/CDP (eventos confiados, no
         llamadas internas del juego): mantener Space para cargar el plunger,
         soltarlo, teclas de flipper, Shift+←/→ para nudge y un click de
         ratón en el tercio izquierdo de la mesa como flipper.

Mide además lo que un humano no ve: errores de consola (tienen que ser 0),
peticiones HTTP >= 400 (tienen que ser 0) y el recuento de frames/pasos.

El servidor es el del propio proyecto (`node serve.ts`), levantado en un
puerto libre; el navegador es el Chromium de Playwright. Si la build de
Playwright del venv no tiene su Chromium descargado, se reutiliza el que ya
hay en ~/.cache/ms-playwright (se anuncia en el informe).

Uso:
    ~/.hermes/cache/scratch/venv-uitest/bin/python game/test/harness/run.py
    ~/.hermes/cache/scratch/venv-uitest/bin/python game/test/harness/run.py --headed
    ~/.hermes/cache/scratch/venv-uitest/bin/python game/test/harness/run.py --play-seconds 90

Salidas (en game/test/harness/):
    01-inicio.jpg  02-lanzamiento.jpg  03-juego.jpg  04-drenaje.jpg  report.json

Sale con 0 si: 4 capturas, 0 errores de consola, 0 peticiones >= 400 y se
observó al menos un drenaje; 1 en caso contrario (el motivo va en el informe).
"""
from __future__ import annotations

import argparse
import json
import os
import socket
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent          # game/test/harness
REPO = HERE.parents[2]                          # raíz del repo
PORT_RANGE = (8300, 8399)

# Contador de frames reales: se instala antes de que cargue main.js.
INIT_JS = """
window.__harnessFrames = 0;
const origRaf = window.requestAnimationFrame.bind(window);
window.requestAnimationFrame = (cb) => origRaf((ts) => {
  window.__harnessFrames += 1;
  cb(ts);
});
window.__harnessEvents = {};
"""

# La cola de eventos de physics se vacía cada frame, así que se envuelve con
# un Proxy para llevar la cuenta (mismo truco que game/test/vent-probe.mjs).
ARM_JS = """
() => {
  const w = window.__abyss.world();
  if (w.__harnessArmed) return;
  const raw = w.events;
  w.events = new Proxy(raw, {
    get(target, prop, recv) {
      if (prop === 'push') {
        return (...items) => {
          for (const it of items) {
            window.__harnessEvents[it.type] = (window.__harnessEvents[it.type] || 0) + 1;
          }
          return Reflect.apply(Array.prototype.push, target, items);
        };
      }
      return Reflect.get(target, prop, recv);
    },
  });
  w.__harnessArmed = true;
}
"""

SNAPSHOT_JS = """
() => {
  const w = window.__abyss.world();
  const g = window.__abyss.game();
  return {
    mode: w.mode, state: g.state, t: w.t, balls: g.balls, score: g.score,
    tilted: w.tilted, plungeCharge: g.plungeCharge, ventRides: w.ventRides,
    rampCd: w.rampCd,
    ball: { x: w.ball.x, y: w.ball.y, vx: w.ball.vx, vy: w.ball.vy },
  };
}
"""


def log(msg: str) -> None:
    print(f"[harness] {msg}", flush=True)


def free_port() -> int:
    """Puerto libre: primero un barrido del rango preferido, si no uno efímero."""
    for port in range(*PORT_RANGE):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def wait_port(port: int, timeout: float = 12.0) -> bool:
    end = time.time() + timeout
    while time.time() < end:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.settimeout(0.3)
            if s.connect_ex(("127.0.0.1", port)) == 0:
                return True
        time.sleep(0.15)
    return False


def start_server(port: int) -> subprocess.Popen:
    """El servidor del propio proyecto: `node serve.ts --port N` (sirve game/)."""
    proc = subprocess.Popen(
        ["node", "serve.ts", "--port", str(port)],
        cwd=str(REPO), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
    )
    if not wait_port(port):
        out = proc.communicate(timeout=5)[0] if proc.poll() is not None else ""
        raise RuntimeError(f"serve.ts no abrió el puerto {port}: {out[:400]}")
    return proc


def find_browser(headed: bool) -> str | None:
    """Chromium de Playwright: el que toca a la build, o el que ya hay instalado."""
    root = Path(os.environ.get("PLAYWRIGHT_BROWSERS_PATH") or Path.home() / ".cache" / "ms-playwright")
    if not root.is_dir():
        return None
    want = "chromium-*" if headed else "chromium_headless_shell-*"
    candidates = sorted(root.glob(want), reverse=True)
    for cand in candidates:
        exe = cand / ("chrome-linux64/chrome" if headed else "chrome-headless-shell-linux64/chrome-headless-shell")
        if exe.exists():
            return str(exe)
    return None


def main() -> int:
    ap = argparse.ArgumentParser(description="Harness humano de Abyss Glow (capturas + input real)")
    ap.add_argument("--play-seconds", type=float, default=60.0,
                    help="segundos máximos de partida con el jugador automático (por defecto 60)")
    ap.add_argument("--headed", action="store_true", help="muestra el navegador (para mirarlo en vivo)")
    args = ap.parse_args()

    OUT = HERE
    OUT.mkdir(parents=True, exist_ok=True)
    shots = [
        ("01-inicio.jpg", "pantalla de inicio, antes de tocar nada"),
        ("02-lanzamiento.jpg", "justo después de soltar Space: la bola sale del carril"),
        ("03-juego.jpg", "en juego, con el jugador trabajando los flippers"),
        ("04-drenaje.jpg", "en el instante en que la bola cae por el desagüe"),
    ]

    port = free_port()
    server = start_server(port)
    url = f"http://127.0.0.1:{port}/index.html"
    log(f"servidor: node serve.ts --port {port}")

    report: dict = {
        "url": url,
        "server": f"node serve.ts --port {port}",
        "started_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "play_seconds_limit": args.play_seconds,
        "headless": not args.headed,
        "screenshots": [],
        "console_errors": [],
        "console_warnings": [],
        "page_errors": [],
        "requests_ge_400": [],
        "request_failures": [],
        "inputs": {"space_held_ms": 0, "flips_keyboard": 0, "flips_mouse": 0, "nudges": 0},
        "poll_steps": 0,
        "frames": 0,
        "sim_seconds": 0.0,
        "wall_seconds": 0.0,
        "game": {},
        "events": {},
        "drain_seen": False,
    }
    ok = True
    t_start = time.time()

    with sync_playwright() as p:
        launch_kwargs = {"headless": not args.headed}
        exe = None
        try:
            browser = p.chromium.launch(**launch_kwargs)
        except Exception as first:                       # noqa: BLE001
            exe = find_browser(args.headed)
            if not exe:
                server.terminate()
                raise RuntimeError(
                    "No hay Chromium para Playwright. Ejecuta `playwright install chromium` "
                    f"(error original: {first})"
                ) from first
            log(f"build de Playwright sin navegador propio; uso {exe}")
            report["browser_executable"] = exe
            browser = p.chromium.launch(executable_path=exe, **launch_kwargs)

        context = browser.new_context(viewport={"width": 900, "height": 1150})
        page = context.new_page()
        page.add_init_script(INIT_JS)

        page.on("console", lambda m: (
            report["console_errors"].append(m.text) if m.type == "error"
            else report["console_warnings"].append(m.text) if m.type == "warning" else None
        ))
        page.on("pageerror", lambda e: report["page_errors"].append(str(e)))
        page.on("response", lambda r: report["requests_ge_400"].append(
            {"status": r.status, "url": r.url}) if r.status >= 400 else None)
        page.on("requestfailed", lambda r: report["request_failures"].append(
            {"url": r.url, "error": r.failure}))

        def shot(name: str, when: str, sim_t: float) -> None:
            path = OUT / name
            page.screenshot(path=str(path), type="jpeg", quality=88)
            report["screenshots"].append(
                {"file": f"game/test/harness/{name}", "when": when, "sim_seconds": round(sim_t, 2)})
            log(f"captura {name} ({when}, t={sim_t:.2f}s)")

        def snap() -> dict:
            report["poll_steps"] += 1
            page.evaluate(ARM_JS)
            return page.evaluate(SNAPSHOT_JS)

        # ---- OJOS 1: la mesa en reposo, con la pista de inicio -------------
        page.goto(url, wait_until="load")
        page.wait_for_function("() => !!window.__abyss")
        page.wait_for_timeout(800)
        s0 = snap()
        shot(*shots[0], s0["t"])

        # ---- MANOS 1: el plunger. Space apretado ~0,95 s y suelto ----------
        report["inputs"]["space_held_ms"] = 950
        page.keyboard.down("Space")
        page.wait_for_timeout(950)
        page.keyboard.up("Space")
        launched = False
        for _ in range(120):
            s = snap()
            if s["mode"] == "play":
                launched = True
                break
            page.wait_for_timeout(50)
        report["launch_ok"] = launched
        log("lanzamiento OK" if launched else "la bola NO salió del carril")
        page.wait_for_timeout(320)
        shot(*shots[1], snap()["t"])

        # ---- MANOS 2 + OJOS 3: se juega hasta tener todo el repertorio -----
        # El primer drenaje se fotografía y la partida sigue: el harness tiene
        # que demostrar flipper de teclado, flipper de ratón y los dos nudges.
        deadline = time.time() + args.play_seconds
        held = {"ArrowLeft": False, "ArrowRight": False}
        mouse_used = False
        nudged_left = False
        nudged_right = False
        got_play_shot = False
        prev_mode = snap()["mode"]
        last_t = 0.0

        def inputs_done() -> bool:
            i = report["inputs"]
            return (i["flips_keyboard"] > 0 and i["flips_mouse"] > 0
                    and i["nudges"] >= 2)

        while time.time() < deadline:
            s = snap()
            last_t = s["t"]
            b = s["ball"]

            # transiciones de la bola: el primer drenaje es el de la captura
            if prev_mode == "play" and s["mode"] == "lane":
                if not report["drain_seen"]:
                    report["drain_seen"] = True
                    shot(*shots[3], s["t"])
            prev_mode = s["mode"]

            # partida terminada: si falta repertorio, se arranca otra
            if s["state"] == "over":
                if inputs_done():
                    break
                page.keyboard.press("Space")
                page.wait_for_timeout(300)
                continue

            # captura «en juego» a los 4 s de simulación
            if not got_play_shot and s["t"] >= 4.0:
                shot(*shots[2], s["t"])
                got_play_shot = True

            # flipper de teclado: gatillo cuando la bola desciende hacia la boca
            want = {"ArrowLeft": False, "ArrowRight": False}
            if s["mode"] == "play" and b["vy"] > 0 and 820 < b["y"] < 1010:
                if 230 < b["x"] < 384:
                    want["ArrowLeft"] = True
                elif 384 <= b["x"] < 540:
                    want["ArrowRight"] = True
                if b["y"] > 900:
                    want["ArrowLeft"] = want["ArrowRight"] = True
            for key, down in want.items():
                if down and not held[key]:
                    page.keyboard.down(key)
                    held[key] = True
                    report["inputs"]["flips_keyboard"] += 1
                elif not down and held[key]:
                    page.keyboard.up(key)
                    held[key] = False

            # flipper de RATÓN: un clic sostenido en el tercio izquierdo
            if (not mouse_used and s["mode"] == "play" and b["vy"] > 0
                    and b["y"] > 820 and b["x"] < 384):
                box = page.locator("#table").bounding_box()
                page.mouse.move(box["x"] + box["width"] * 0.15, box["y"] + box["height"] * 0.90)
                page.mouse.down()
                page.wait_for_timeout(160)
                page.mouse.up()
                report["inputs"]["flips_mouse"] += 1
                mouse_used = True
                log("flipper con ratón (tercio izquierdo)")

            # MANOS 3: un nudge a cada lado (dos = el medidor de tilt no se llena)
            if not nudged_left and s["t"] > 1.5 and s["mode"] == "play":
                page.keyboard.press("Shift+ArrowLeft")
                report["inputs"]["nudges"] += 1
                nudged_left = True
                log("nudge Shift+←")
            if not nudged_right and s["t"] > 3.0 and s["mode"] == "play":
                page.keyboard.press("Shift+ArrowRight")
                report["inputs"]["nudges"] += 1
                nudged_right = True
                log("nudge Shift+→")

            if inputs_done() and report["drain_seen"] and got_play_shot:
                # todo el repertorio demostrado: no hace falta alargar
                if s["mode"] == "play":
                    break

            page.wait_for_timeout(30)

        # soltar las teclas que queden apretadas
        for key, down in held.items():
            if down:
                page.keyboard.up(key)

        if not got_play_shot:
            shot(*shots[2], last_t)

        report["frames"] = page.evaluate("() => window.__harnessFrames")
        report["events"] = page.evaluate("() => window.__harnessEvents")
        s_end = snap()
        report["sim_seconds"] = round(s_end["t"], 2)
        report["game"] = {
            "state": s_end["state"], "mode": s_end["mode"], "balls": s_end["balls"],
            "score": s_end["score"], "tilted": s_end["tilted"],
        }
        report["wall_seconds"] = round(time.time() - t_start, 2)

        browser.close()

    server.terminate()
    try:
        server.wait(timeout=5)
    except subprocess.TimeoutExpired:
        server.kill()

    # ---- informe -----------------------------------------------------------
    missing = [name for name, _ in shots
               if not any(x["file"].endswith(name) for x in report["screenshots"])]
    report["missing_screenshots"] = missing
    report["inputs_ok"] = (report["inputs"]["flips_keyboard"] > 0
                           and report["inputs"]["flips_mouse"] > 0
                           and report["inputs"]["nudges"] >= 2)
    report["ok"] = (not report["console_errors"] and not report["page_errors"]
                    and not report["requests_ge_400"] and not report["request_failures"]
                    and not missing and report["drain_seen"] and report["inputs_ok"])
    report["finished_at"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    (OUT / "report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")

    print()
    print("=== INFORME DEL HARNESS HUMANO ===")
    print(f"frames reales (rAF)   : {report['frames']}")
    print(f"pasos del driver      : {report['poll_steps']}")
    print(f"segundos de simulación: {report['sim_seconds']}   (pared: {report['wall_seconds']} s)")
    print(f"inputs                : space {report['inputs']['space_held_ms']} ms · "
          f"flips teclado {report['inputs']['flips_keyboard']} · "
          f"flips ratón {report['inputs']['flips_mouse']} · "
          f"nudges {report['inputs']['nudges']}")
    print(f"eventos del juego     : {report['events']}")
    print(f"estado final          : {report['game']}")
    print(f"errores de consola    : {len(report['console_errors'])} {report['console_errors']}")
    print(f"errores de página     : {len(report['page_errors'])} {report['page_errors']}")
    print(f"peticiones >= 400     : {len(report['requests_ge_400'])} {report['requests_ge_400']}")
    print(f"peticiones fallidas   : {len(report['request_failures'])} {report['request_failures']}")
    print(f"capturas              : {[x['file'] for x in report['screenshots']]}")
    print(f"drenaje observado      : {report['drain_seen']}")
    print(f"repertorio de manos    : {'completo' if report['inputs_ok'] else 'INCOMPLETO'}")
    print(f"informe               : game/test/harness/report.json")
    print(f"RESULTADO             : {'OK' if report['ok'] else 'FALLO'}")
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
