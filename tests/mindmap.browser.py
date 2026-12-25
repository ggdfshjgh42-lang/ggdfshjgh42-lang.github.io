#!/usr/bin/env python3
"""Local Playwright regression. Run python tests/mindmap.browser.py [--browser PATH]."""
import argparse
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import threading

from playwright.sync_api import expect, sync_playwright


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def clipboard_image(page, color, width=480):
    return page.evaluate("""async ([color, width]) => {
        const c = document.createElement('canvas');
        c.width = width; c.height = 240;
        const ctx = c.getContext('2d');
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, width, 240);
        const png = await new Promise(r => c.toBlob(r));
        await navigator.clipboard.write([new ClipboardItem({'image/png': png})]);
        return c.toDataURL().split(',')[1];
    }""", [color, width])


def image_ready(page, width):
    page.wait_for_function("w => document.querySelector('.box img')?.naturalWidth === w", arg=width)


def download(page, selector):
    page.locator("#board-menu").click()
    with page.expect_download() as pending:
        page.locator(selector).click()
    return pending.value.path().read_bytes()


def check_board(page):
    loc, key = page.locator, page.keyboard.press
    expect(loc("#boards")).not_to_contain_text("旧版")
    expect(loc("#copy-mindspace")).to_have_count(0)
    loc("#new").click()
    loc("#shapes").click()
    loc("#shape-menu [data-tool=rect]").click()
    page.mouse.move(380, 260)
    page.mouse.down()
    page.mouse.move(780, 560, steps=4)
    page.mouse.up()
    loc(".box").dblclick()
    page.keyboard.insert_text("原文字")
    key("Enter")
    png = clipboard_image(page, "#237c56")
    key("Control+v")
    image_ready(page, 480)
    expect(loc(".shape span")).to_have_text("原文字")
    expect(loc(".box")).to_have_count(1)

    # A second paste during an edit keeps both the selection and the caption.
    loc(".box").dblclick()
    key("End")
    clipboard_image(page, "#c35030", 320)
    key("Control+v")
    image_ready(page, 320)
    expect(loc(".shape textarea")).to_be_focused()
    page.keyboard.insert_text("保留")
    key("Enter")
    expect(loc(".shape span")).to_have_text("原文字保留")
    key("Control+z")
    image_ready(page, 480)
    key("Control+y")
    image_ready(page, 320)
    loc(".box").click()
    loc("#view-picture").click()
    expect(loc("#picture-viewer")).to_be_visible()
    key("Escape")
    loc("#clear-picture").click()
    expect(loc(".shape img")).to_have_count(0)
    expect(loc(".shape span")).to_have_text("原文字保留")
    key("Control+z")
    page.reload()
    image_ready(page, 320)
    expect(loc(".shape span")).to_have_text("原文字保留")

    # Check a pixel of the exported file, not just the download event.
    exported = base64.b64encode(download(page, "#export")).decode()
    assert page.evaluate("""async payload => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + payload;
        await img.decode();
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.drawImage(img, -Math.floor(img.width / 2), -Math.floor(img.height / 2));
        return [...ctx.getImageData(0, 0, 1, 1).data];
    }""", exported) == [195, 80, 48, 255]
    loc(".box").click()
    key("Control+d")
    expect(loc(".box img")).to_have_count(2)
    backup = download(page, "#backup-json")
    data = json.loads(backup)
    assert len(data["images"]) == 1
    assert "base64" not in page.evaluate("localStorage.getItem('qingtu.freeboard.v1')")

    loc("#new").click()
    page.mouse.click(490, 340)
    key("Control+v")
    image_ready(page, 320)
    photo = loc(".loose-picture img")
    before = photo.bounding_box()
    handle = loc('.resize-point[data-corner="se"]').bounding_box()
    page.mouse.move(handle["x"]+5, handle["y"]+5)
    page.mouse.down()
    page.mouse.move(handle["x"]+85, handle["y"]+65, steps=3)
    page.mouse.up()
    after = photo.bounding_box()
    assert after["width"] > before["width"] and abs(after["width"] / after["height"] - 4/3) < .01
    loc("#new").click()
    loc("#mind-menu-button").click()
    loc('[data-template="cream"]').click()
    loc(".topic").nth(1).click()
    loc("#pictures").click()
    loc("#paste-picture").click()
    image_ready(page, 320)
    expect(loc(".topic.selected span")).to_have_text("分支 1")
    loc(".topic").first.click()
    loc("#fold").click()
    expect(loc(".box img")).to_have_count(0)
    loc("#fold").click()
    image_ready(page, 320)

    # Plain text, spreadsheets and the board title retain their native paths.
    loc("#new").click()
    page.mouse.dblclick(400, 400)
    page.evaluate("navigator.clipboard.writeText('普通文字')")
    key("Control+v")
    expect(loc("textarea")).to_have_value("普通文字")
    key("Enter")
    page.evaluate("""png => {
        const data = new DataTransfer();
        data.setData('text/html', '<img src="data:image/png;base64,' + png + '">');
        document.dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, cancelable: true}));
    }""", png)
    image_ready(page, 480)
    expect(loc(".box span")).to_have_text("普通文字")
    loc("#clear-picture").click()
    key("g")
    page.mouse.click(810, 430)
    page.evaluate(r"navigator.clipboard.writeText('甲\t乙\n左\t右')")
    key("Control+v")
    expect(loc(".grid-cell").nth(4)).to_have_text("右")
    loc("#board-menu").click()
    loc("#rename").click()
    clipboard_image(page, "#237c56")
    key("Control+v")
    expect(loc(".box img")).to_have_count(0)
    loc("#cancel").click()
    return backup, base64.b64decode(png)


def check_mobile(page, backup, png):
    loc = page.locator
    for width in (320, 360, 390, 680, 681, 780, 820, 851):
        page.set_viewport_size({"width": width, "height": 820})
        tools = loc("#tools").bounding_box()
        assert tools["x"] >= 0 and tools["x"] + tools["width"] <= width
        if width > 680:
            assert tools["x"] + tools["width"] <= loc("#actions").bounding_box()["x"]
    page.set_viewport_size({"width": 360, "height": 780})
    loc("#new").tap()
    loc("#shapes").tap()
    loc("#shape-menu [data-tool=ellipse]").tap()
    page.touchscreen.tap(180, 330)
    loc("#pictures").tap()
    with page.expect_file_chooser() as chooser:
        loc("#choose-picture").tap()
    chooser.value.set_files({"name": "phone.png", "mimeType": "image/png", "buffer": png})
    image_ready(page, 480)
    expect(loc(".shape img")).to_have_count(1)
    photo = loc(".shape img").bounding_box()
    assert abs(photo["width"] / photo["height"] - 2) < .01
    loc("#board-menu").tap()
    loc("#backup-file").set_input_files({"name": "board.json", "mimeType": "application/json", "buffer": backup})
    image_ready(page, 320)
    expect(loc(".shape img")).to_have_count(2)
    page.reload()
    image_ready(page, 320)
    loc("#board-menu").tap()
    expect(loc("#board-list button")).to_have_count(4)
    # Documents from the previous release must still load with their notes.
    old = {"format": "qingtu-backup-v1", "boards": [{"name": "已存画布", "items": [
        {"type": "box", "id": "one", "x": 1, "y": 2, "text": "记录", "tone": "mint", "legacyNote": "原备注"}
    ]}]}
    loc("#backup-file").set_input_files({"name": "v1.json", "mimeType": "application/json",
                                         "buffer": json.dumps(old).encode()})
    expect(loc(".box")).to_have_attribute("title", "备注：原备注")
    expect(loc(".box span")).to_have_text("记录")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--browser", default=os.getenv("PLAYWRIGHT_CHROMIUM_EXECUTABLE"))
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(root))) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=args.browser)
        address = f"http://127.0.0.1:{server.server_port}/mindmap/"
        errors = []
        try:
            desktop = browser.new_page(permissions=["clipboard-read", "clipboard-write"],
                                       viewport={"width": 1280, "height": 880})
            desktop.on("pageerror", lambda e: errors.append(str(e)))
            desktop.goto(address)
            backup, png = check_board(desktop)
            phone = browser.new_page(is_mobile=True, has_touch=True, viewport={"width": 360, "height": 780})
            phone.on("pageerror", lambda e: errors.append(str(e)))
            phone.goto(address)
            check_mobile(phone, backup, png)
            assert not errors, errors
            print("Mind map desktop and touch checks passed")
        finally:
            browser.close()
            server.shutdown()


if __name__ == "__main__":
    main()
