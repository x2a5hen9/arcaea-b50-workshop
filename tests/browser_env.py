"""Shared Playwright configuration. Default to Chrome and file URLs."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def launch(driver, profile=None):
    executable = os.environ.get('B50_CHROME')
    options = {'executable_path': executable} if executable else {'channel': 'chrome'}
    if profile is not None:
        return driver.chromium.launch_persistent_context(profile, headless=True, **options)
    return driver.chromium.launch(headless=True, **options)


def address(entry):
    base = os.environ.get('B50_BASE', ROOT.as_uri()).rstrip('/')
    return base + '/' + entry


def use_opus(page):
    # Only modify the runtime test page. Never change the shipped codecs.
    print('TEST ONLY: Opus replaces AAC for this page')
    page.evaluate("""() => {
    const M=Mediabunny, Original=M.AudioBufferSource, adapted=Object.create(M)
    Object.defineProperties(adapted,{
      canEncodeAudio:{value:(_,config)=>M.canEncodeAudio('opus',config)},
      AudioBufferSource:{value:class extends Original {
        constructor(options){super({...options,codec:'opus'})}
      }}
    })
    window.Mediabunny=adapted
    }""")
