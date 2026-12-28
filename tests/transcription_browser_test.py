"""Chromium fake mic. Optionally pass a directory containing IDMT dataset2 audio."""
import asyncio
import json
from pathlib import Path
import sys

import numpy as np
from playwright.async_api import async_playwright
from scipy.io import wavfile
from scipy.signal import resample_poly

import mic_test as mic


def recording():
    sr = mic.SR
    out = np.zeros(10 * sr)
    out[sr:3 * sr] = np.random.default_rng(821).uniform(-.2, .2, 2 * sr)
    if len(sys.argv) > 1:
        rate, x = wavfile.read(Path(sys.argv[1]) / "AR_G_V_bending.wav")
        signal = resample_poly(x[round(rate * 1.2):round(rate * 5.1)].astype(float), sr, rate)
    else:
        t = np.arange(3 * sr) / sr
        hz = 440 * 2 ** ((60 + np.clip(t - .4, 0, 1) - 69) / 12)
        phase = np.cumsum(2 * np.pi * hz / sr)
        signal = (np.sin(phase) + .45 * np.sin(2 * phase) + .2 * np.sin(3 * phase)) * np.exp(-t)
    out[4 * sr:4 * sr + len(signal)] = .4 * signal / np.max(np.abs(signal))
    wav = Path(mic.CACHE) / "transcription.wav"
    wavfile.write(wav, sr, (out * 32767).astype(np.int16))
    return wav


async def run(browser, url):
    page = await browser.new_page(permissions=["microphone"], viewport={"width": 390, "height": 844})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    await page.goto(url)
    await page.wait_for_timeout(700)
    await page.evaluate("openHome('guitar');openLab()")
    await page.locator('[data-lab="transcribe"]').click()
    await page.wait_for_function("parseFloat(document.querySelector('#trTime').textContent)>3.25", timeout=9000)
    assert await page.locator("#trSave").is_disabled()
    assert not await page.locator("#trEvents .row").count()
    await page.wait_for_function("parseFloat(document.querySelector('#trTime').textContent)>8.45", timeout=9000)
    await page.locator("#trPause").click()
    before = await page.locator("#trTime").inner_text()
    await page.wait_for_timeout(180)
    assert await page.locator("#trTime").inner_text() == before
    await page.screenshot(path=str(Path(mic.CACHE) / "transcription.png"))
    async with page.expect_download() as result:
        await page.locator("#trSave").click(timeout=2500)
    note_file = await (await result.value).path()
    notes = json.loads(note_file.read_text())["notes"]
    print([(n["midi"], n["start"], n["end"], n["bend"]) for n in notes])
    assert any(n["midi"] == 60 and 70 < n["bend"] < 135 and
               n["end"] - n["start"] > 2 and len(n["points"]) > 100 for n in notes)
    await page.locator("#trClear").click()
    assert await page.locator("#trSave").is_disabled()
    await page.locator("#trPause").click()
    await page.wait_for_function("parseFloat(document.querySelector('#trTime').textContent)>.1")
    await page.locator("#trRoll").locator("xpath=ancestor::section[1]").locator("[data-back]").click()
    assert await page.evaluate("!Ear.tap && !Mic.active")
    assert not errors, errors


async def main():
    wav = recording()
    server, url = mic.serve()
    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch(executable_path=mic.CHROME, args=[
                "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
                f"--use-file-for-fake-audio-capture={wav}%noloop", "--autoplay-policy=no-user-gesture-required"])
            await run(browser, url)
            await browser.close()
    finally:
        server.shutdown()


if __name__ == "__main__":
    asyncio.run(main())
