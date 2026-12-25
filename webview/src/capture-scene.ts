/**
 * Guide screenshot scenes. The host sets `data-capture-scene` only when
 * `scripts/guide/capture.ps1` launches VS Code with `DEVPULSE_CAPTURE_SCENE`.
 * In normal use the attribute is absent and this does nothing.
 */
let applied = false

export function applyCaptureScene(): void {
  const scene = document.body.dataset.captureScene
  if (!scene || applied) return
  applied = true
  if (scene === 'heatmap') {
    void waitFor<HTMLInputElement>('.heatmap-toolbar input[type="checkbox"]').then(async (toggle) => {
      if (!toggle.checked) toggle.click()
      // The heatmap re-renders with values; scroll after it settles and once more after late layout.
      for (const delay of [2_500, 3_000]) {
        await new Promise((resolve) => setTimeout(resolve, delay))
        document.querySelector('.time-pattern-panel')?.scrollIntoView({ block: 'start' })
      }
    })
  } else if (scene === 'breakdown') {
    void waitFor<HTMLButtonElement>('.breakdown-panel [aria-expanded="false"]').then(async (toggle) => {
      const directory = document.querySelector<HTMLButtonElement>('.breakdown-panel .heatmap-resolution button:last-child')
      directory?.click()
      toggle.click()
      // Charts above load lazily and push the panel down, so scroll once more after late layout.
      for (const delay of [2_500, 3_000]) {
        await new Promise((resolve) => setTimeout(resolve, delay))
        document.querySelector('.breakdown-panel')?.scrollIntoView({ block: 'start' })
      }
    })
  } else if (scene === 'table') {
    void waitFor('.table-panel').then((panel) => panel.scrollIntoView({ block: 'start' }))
  }
}

async function waitFor<T extends Element = HTMLElement>(selector: string, timeoutMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const element = document.querySelector<T>(selector)
    if (element) {
      // Give lazy charts a moment to lay out before scrolling.
      await new Promise((resolve) => setTimeout(resolve, 800))
      return element
    }
    if (Date.now() > deadline) throw new Error(`Capture scene element not found: ${selector}`)
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}
