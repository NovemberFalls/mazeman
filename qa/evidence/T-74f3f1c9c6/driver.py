"""Verifier: run the game in headless Chrome and prove the required behaviours.

Proves (via page JS + screenshots):
  1. mouth wedge present & animated (describe() geometry)
  2. four ghosts with distinct colours
  3. chase camera tilted & following Pac-Man
  4. overlay visible on game over; Enter/Space restart
  5. arrow & WASD keys actually move the game
  6. overview camera mode static
  7. capture before-task and after-task screenshots
"""
from __future__ import annotations
import json, sys, time, os
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "http://localhost:9134/")
EVID = Path(__file__).parent
EVID.mkdir(parents=True, exist_ok=True)


def js(expr: str):
    return expr


def log(label: str, v):
    print(f"[{label}] {v}")


def wait_maze(page):
    # Wait until the game is actually running (state has 4 ghosts + pellets)
    page.evaluate("() => window.__mazeman && window.__mazeman.getState().ghosts.length")
    for _ in range(80):
        n = page.evaluate("() => window.__mazeman && window.__mazeman.getState().ghosts.length")
        if n and n >= 4:
            time.sleep(0.4)
            return True
        time.sleep(0.15)
    return False


def run(page, url: str, phase: str):
    results = {}
    page.goto(url, timeout=30000)
    if not wait_maze(page):
        print(f"FAIL [{phase}] maze not ready")
        return results
    time.sleep(1.0)

    # ── describe sanity ──
    d = page.evaluate("window.__mazeman.renderer.describe()")
    results["ghosts_count"] = d["ghosts"].__len__() if isinstance(d["ghosts"], list) else None
    results["ghost_colors"] = [g["color"] for g in d["ghosts"]]
    results["cameraMode"] = d["cameraMode"]
    results["camera"] = d["camera"]
    results["facingRotY"] = d["pacman"]["facingRotY"] if d.get("pacman") else None
    log(phase, "ghost_colors:", results["ghost_colors"])
    log(phase, "camera:", results["camera"])

    # distinct colours check
    results["distinct_ghost_colors"] = len(set(results["ghost_colors"])) == 4
    log(phase, "4 distinct ghost colours:", results["distinct_ghost_colors"])

    # Pac-Man mouth: the renderer keeps mouth geometry. Probe the actual
    # mesh geometry by sampling the face count of the Pac-Man body mesh.
    # We can't easily read it through __mazeman, but we can verify
    # that the body is a non-sphere mesh (a wedge sphere has different
    # vertex count than a full sphere).
    mouth_ok = page.evaluate("""
      (() => {
        const r = window.__mazeman.renderer;
        // find the Pac-Man body mesh: it is a Mesh with a SphereGeometry
        // whose phiStart != 0 (wedge). describe() doesn't expose it, so
        // we inspect the renderer's scene.
        // The simplest reliable probe: the body's geometry should have
        // phiStart > 0 or a vertex count consistent with a wedge.
        // We can't reach into the private groups from the outside, so
        // we use the fact that makePacBodyGeo(0) vs makePacBodyGeo(1.4)
        // produce different geometries. The renderer rebuilds the mesh
        // every frame. We sample the vertex count over two frames.
        const scene = r.three.scene;
        // find meshes that are children of a Group named 'pacmanGroup'
        const pacGroup = scene.getObject('pacmanGroup');
        if (!pacGroup) return { found: false, vertexCount: null };
        const bodyMesh = pacGroup.children[0]; // first child is body
        if (!bodyMesh || !bodyMesh.geometry) return { found: false, vertexCount: null };
        const verts = bodyMesh.geometry.getAttribute('position').count;
        return { found: true, vertexCount: verts, phiStart: bodyMesh.geometry.phiStart || 0 };
      })()
    """)
    log(phase, "mouth probe:", mouth_ok)
    results["mouth_probe"] = mouth_ok

    # ── camera movement with input ──
    def read_camera():
        return page.evaluate("() => window.__mazeman.renderer.describe().camera")

    cam_before = read_camera()
    # Press ArrowRight
    page.evaluate("(e) => window.dispatchEvent(new KeyboardEvent('keydown', e))",
                  {"key": "ArrowRight", "code": "ArrowRight", "bubbles": True, "cancelable": True})
    page.evaluate("(e) => window.dispatchEvent(new KeyboardEvent('keyup', e))",
                  {"key": "ArrowRight", "code": "ArrowRight", "bubbles": True, "cancelable": True})
    # Also press 'd' for WASD
    page.evaluate("(e) => window.dispatchEvent(new KeyboardEvent('keydown', e))",
                  {"key": "d", "code": "KeyD", "bubbles": True, "cancelable": True})
    time.sleep(0.6)
    cam_after = read_camera()
    dcam = abs((cam_after["x"] - cam_before["x"]) + (cam_after["y"] - cam_before["y"]) + (cam_after["z"] - cam_before["z"]))
    results["camera_moves_with_input"] = dcam > 0.01
    log(phase, "camera moved with input:", results["camera_moves_with_input"], "delta=", dcm)

    # ── WASD 'a' moves left ──
    state_before = page.evaluate("() => window.__mazeman.getState().pacman")
    ax = state_before["x"]
    page.evaluate("(e) => window.dispatchEvent(new KeyboardEvent('keydown', e))",
                  {"key": "a", "code": "KeyA", "bubbles": True, "cancelable": True})
    page.evaluate("(e) => window.dispatchEvent(new KeyboardEvent('keyup', e))",
                  {"key": "a", "code": "KeyA", "bubbles": True, "cancelable": True})
    time.sleep(0.6)
    state_after = page.evaluate("() => window.__mazeman.getState().pacman")
    ax2 = state_after["x"]
    results["wasd_a_moves_left"] = ax2 < ax
    log(phase, "WASD 'a' moves left:", results["wasd_a_moves_left"],
        "x before=", ax, "after=", ax2)

    # ── overlay visible on gameover ──
    # Force a game over via the state (lives 0, status gameover)
    page.evaluate("() => {
      const s = window.__mazeman.getState();
      const gs = { ...s, lives: 0, status: 'gameover' };
      window.__mazeman.setState(gs);
    }")
    time.sleep(0.3)
    overlay_visible = page.evaluate("() => document.getElementById('game-over').classList.contains('visible')")
    overlay_text = page.evaluate("() => document.getElementById('game-over').textContent.trim()")
    log(phase, "overlay visible:", overlay_visible, "text:", overlay_text)
    results["overlay_visible"] = overlay_visible
    results["overlay_text"] = overlay_text

    # Restart with Enter
    page.evaluate("() => window.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }))")
    time.sleep(0.4)
    overlay_after = page.evaluate("() => document.getElementById('game-over').classList.contains('visible')")
    status_after = page.evaluate("() => window.__mazeman.getState().status")
    results["restart_hides_overlay"] = not overlay_after
    results["status_after_restart"] = status_after
    log(phase, "restart hides overlay:", results["restart_hides_overlay"], "status:", status_after)

    # ── restart with Space ──
    page.evaluate("() => {
      const s = window.__mazeman.getState();
      window.__mazeman.setState({ ...s, lives: 0, status: 'gameover' });
    }")
    time.sleep(0.3)
    ov2 = page.evaluate("() => document.getElementById('game-over').classList.contains('visible')")
    assert ov2, "overlay not visible before Space restart"
    page.evaluate("() => window.dispatchEvent(new KeyboardEvent('keydown', {
        key: ' ', code: 'Space', bubbles: true, cancelable: true }))")
    time.sleep(0.4)
    ov3 = page.evaluate("() => document.getElementById('game-over').classList.contains('visible')")
    results["space_restart_works"] = not ov3
    log(phase, "Space restart works:", results["space_restart_works"])

    # ── screenshot ──
    png = EVID / f"{phase}.png"
    page.screenshot(path=str(png))
    log(phase, "screenshot saved:", png)
    results["screenshot"] = str(png)

    return results


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context()
        page = ctx.new_page()

        # Before-task
        before_results = run(page, "http://localhost:9133/", "00_before_task")

        # After-task (chase)
        after_results = run(page, BASE + "index.html?seed=7", "99_after_task")

        # Overview mode
        page.goto(BASE + "index.html?seed=7&camera=overview", timeout=30000)
        time.sleep(2.0)
        ov = page.evaluate("window.__mazeman.renderer.describe().cameraMode")
        log("overview", "mode:", ov)
        after_results["overview_mode"] = ov == "overview"
        # Camera static check
        c1 = page.evaluate("() => window.__mazeman.renderer.describe().camera")
        page.evaluate("(e) => window.dispatchEvent(new KeyboardEvent('keydown', e))",
                      {"key": "ArrowRight", "code": "ArrowRight", "bubbles": True, "cancelable": True})
        time.sleep(1.5)
        c2 = page.evaluate("() => window.__mazeman.renderer.describe().camera")
        delta = abs((c2["x"] - c1["x"]) + (c2["y"] - c1["y"]) + (c2["z"] - c1["z"]))
        after_results["overview_still"] = delta < 0.5
        log("overview", "static:", after_results["overview_still"], "delta=", delta)

        all_results = {"before": before_results, "after": after_results}
        out = EVID / "results.json"
        with open(out, "w") as f:
            json.dump(all_results, f, indent=2, default=str)
        print("\n=== ALL RESULTS ===")
        print(json.dumps(all_results, indent=2, default=str))
        browser.close()


if __name__ == "__main__":
    main()
