"""Replay noise and guitar samples through the Lab with Chromium's fake mic.
Uses the same dependencies as mic_test.py. Run after building index.html.
"""
import asyncio
import os

import numpy as np
from playwright.async_api import async_playwright
from scipy.io import wavfile
from scipy.signal import lfilter

import mic_test as mic


def recording():
    sr = mic.SR
    out = np.zeros(10 * sr)
    rng = np.random.default_rng(123)

    def add(at, samples, peak):
        start = round(at * sr)
        out[start:start + len(samples)] += samples * (peak / np.max(np.abs(samples)))

    noise = rng.uniform(-1, 1, sr // 2)
    add(1, noise, .2)
    add(2.2, lfilter([.04], [1, -.96], noise) * np.exp(-np.arange(len(noise)) * 12 / sr), .3)
    add(3.4, mic.note(45, .5), .15)  # One string with several strong harmonics.
    add(4.7, noise, .35)
    for at, notes, peak in [(6, [50, 57, 62, 66], .015), (7.8, [45, 52, 57, 60, 64], .07)]:
        for j, midi in enumerate(notes):
            add(at + j * .02, mic.note(midi, .6), peak)
    return (out * 32767).astype(np.int16)


async def check(playwright, url, wav, target):
    args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
            f'--use-file-for-fake-audio-capture={wav}%noloop', '--autoplay-policy=no-user-gesture-required']
    browser = await playwright.chromium.launch(executable_path=mic.CHROME, args=args)
    try:
        page = await browser.new_page(permissions=['microphone'])
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        await page.goto(url)
        await page.wait_for_timeout(800)
        # Catch missing model inputs or weights silently falling back to DSP.
        await page.evaluate("""() => {
            const inferTab = tabProbabilities;
            window.tabEstimates = 0;
            tabProbabilities = (...args) => {
                const result = inferTab(...args);
                if (result) window.tabEstimates++;
                return result;
            };
            const estimate = learnedPitch;
            window.pitchEstimates = 0;
            learnedPitch = (...args) => {
                const result = estimate(...args);
                if (result) window.pitchEstimates++;
                return result;
            };
            openHome('guitar');
            openChordCheck();
        }""")
        if target:
            await page.locator('[data-t="D"]').click()
        await page.wait_for_function('CC.rw >= 5.6 * CC.sr', timeout=12000)
        assert await page.evaluate('CC.log.length === 0 && !CC.lastHeard && !CC.peak')
        assert await page.locator('#ccBig').inner_text() == '–'
        assert await page.locator('.cc-voicing').count() == 0
        assert await page.locator('#ccTab').is_hidden()
        await page.wait_for_function('CC.rw >= 9.4 * CC.sr && CC.log.length >= 2', timeout=8000)
        log = await page.evaluate('CC.log.slice().reverse().map(r => [r.heard, r.counts])')
        assert not errors, errors
        assert log == [['D', True if target else None], ['Am', False if target else None]], log
        estimates = await page.evaluate('window.pitchEstimates')
        print(target or 'Any', log, 'model estimates', estimates)
        assert estimates >= 2
        assert await page.evaluate('window.tabEstimates') >= 2
        staff = page.locator('#ccTab pre')
        assert await staff.is_visible()
        tab = await staff.text_content()
        assert tab.splitlines()[0].split() == ['D', 'Am'], tab
        assert [line[-6:] for line in tab.splitlines()[1:]] == [
            '-0---|', '-1---|', '-2---|', '-2---|', '-0---|', '-----|'], tab
        # The microphone input ends on open Am. Alternate placements
        # change the string layout without changing the pitches or log.
        assert await page.locator('.cc-frets').inner_text() == '× 0 2 2 1 0'
        notes = await page.locator('.cc-notes').inner_text()
        assert notes == 'A2 E3 A3 C4 E4'
        await page.locator('.cc-position').click()
        assert await page.locator('.cc-frets').inner_text() == '5 7 7 5 5 ×'
        assert await page.locator('.cc-notes').inner_text() == notes
        assert await page.locator('.cc-board svg').get_attribute('aria-label') == (
            'Am chord diagram, low to high 5, 7, 7, 5, 5, mute')
        assert await staff.text_content() == tab
        assert await page.evaluate('CC.log.length') == 2
        assert await page.locator('#ccLog .cc-tab').first.inner_text() == '× 0 2 2 1 0'
        assert not errors, errors
    finally:
        await browser.close()


async def main():
    mic.SMP = mic.wav_samples()
    wav = os.path.join(mic.CACHE, 'chord_noise.wav')
    wavfile.write(wav, mic.SR, recording())
    server, url = mic.serve()
    try:
        async with async_playwright() as playwright:
            for target in (None, 'D'):
                await check(playwright, url, wav, target)
    finally:
        server.shutdown()


if __name__ == '__main__':
    asyncio.run(main())
