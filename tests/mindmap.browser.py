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
    page.wait_for_function("w => [...document.querySelectorAll('.box img')].some(img => img.naturalWidth === w)", arg=width)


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
    expect(loc(".shape img")).to_have_count(2)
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
    expect(loc(".shape img")).to_have_count(1)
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
        const canvas = document.createElement('canvas');
        canvas.width=img.width;canvas.height=img.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img,0,0);
        const pixels = ctx.getImageData(0,0,img.width,img.height).data;
        let red = false, green = false;
        for (let i=0;i<pixels.length;i+=4) {
            if (pixels[i]===195 && pixels[i+1]===80 && pixels[i+2]===48) red = true;
            if (pixels[i]===35 && pixels[i+1]===124 && pixels[i+2]===86) green = true;
        }
        return red && green;
    }""", exported)
    loc(".box").click()
    key("Control+d")
    expect(loc(".box img")).to_have_count(4)
    backup = download(page, "#backup-json")
    data = json.loads(backup)
    assert len(data["images"]) == 2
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
    expect(loc(".shape img")).to_have_count(4)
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


def drag(page, x, y, tx, ty, release=True):
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(tx, ty, steps=9)
    if release:
        page.mouse.up()

def check_selection_and_layout(p):
    loc = p.locator
    p.click('#new')

    def current():
        return p.evaluate("() => {const d=JSON.parse(localStorage.getItem('qingtu.freeboard.v1'));return d.boards.find(b=>b.id===d.active)}")

    def items():
        return current()['items']
    for i, (x, y) in enumerate([(320, 340), (560, 340), (840, 410)]):
        p.mouse.dblclick(x, y)
        p.keyboard.insert_text('记录' + str(i + 1))
        p.keyboard.press('Enter')
    p.click('#board-menu')
    p.click('#marquee')
    drag(p, 230, 270, 633, 408)
    expect(loc('.box.selected')).to_have_count(2)
    prev = items()
    drag(p, 320, 340, 356, 408, False)
    expect(loc('.guide')).to_have_count(1)
    p.mouse.up()
    after = items()
    assert after[0]['x'] == prev[0]['x'] + 36 and after[0]['y'] == after[1]['y'] == after[2]['y']
    p.click('#duplicate')
    assert len(items()) == 5
    p.click('#remove')
    assert len(items()) == 3
    p.keyboard.press('Control+z')
    assert len(items()) == 5
    p.keyboard.press('Control+y')
    assert len(items()) == 3
    p.mouse.click(356, 410)
    p.click('#lock-selection')
    assert items()[0]['locked']
    drag(p, 356, 410, 451, 515)
    p.keyboard.press('Delete')
    assert len(items()) == 3 and items()[0]['x'] == after[0]['x']
    p.click('#lock-selection')
    assert not items()[0]['locked']
    p.keyboard.press('Control+f')
    p.fill('#find-text', '记录')
    expect(loc('#find-count')).to_have_text('1 / 3')
    p.keyboard.press('Enter')
    expect(loc('.selected span')).to_have_text('记录2')
    p.keyboard.press('Escape')
    p.click('#in')
    drag(p, 930, 650, 1045, 710)
    p.wait_for_function("document.querySelector('#percent').textContent === '120%'")
    p.wait_for_timeout(500)  # Wait for the camera debounce.
    pos = current()['view']
    p.reload()
    assert current()['view'] == pos, (current()['view'], pos)
    p.click('#board-menu')
    p.click('#focus-mode')
    expect(loc('#tools')).to_be_hidden()
    p.mouse.click(500, 600)
    p.click('#exit-focus')
    expect(loc('#tools')).to_be_visible()
    loc('.box').nth(1).click()
    p.click('#pictures')
    with p.expect_file_chooser() as fc:
        p.click('#choose-picture')
    pictures = p.evaluate("() => ['#b22314','#0d715b'].map((color,i)=>{\n            const c=document.createElement('canvas');c.width=200;c.height=140+i*30;\n            const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,200,180);\n            return c.toDataURL().split(',')[1]})")
    fc.value.set_files([{'name': str(i) + '.png', 'mimeType': 'image/png', 'buffer': base64.b64decode(pic)} for i, pic in enumerate(pictures)])
    expect(loc('.box img')).to_have_count(2)
    p.click('#typeset')
    p.fill('#font-size', '26')
    p.select_option('#font-weight', '700')
    p.eval_on_selector('#font-color', "(el)=>{el.value='#cc4411';el.dispatchEvent(new Event('input'))}")
    p.select_option('#arrange', 'free')
    p.click('#previous-slot')
    rect = loc('#sample-content img').first.bounding_box()
    drag(p, rect['x'] + 20, rect['y'] + 20, rect['x'] + 37, rect['y'] + 39)
    p.click('#apply-layout .primary')
    new = items()[1]
    assert new['fontSize'] == 26 and new['fontColor'] == '#cc4411' and (new['fontWeight'] == 700) and (new['arrange'] == 'free') and (new['picture']['px'] > 0), new
    p.reload()
    p.wait_for_function('Array.from(document.querySelectorAll(".box img")).filter(i=>i.naturalWidth>0).length===2')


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
            check_selection_and_layout(desktop)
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
