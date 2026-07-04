export const desktopRendererToolingStatus = "ready" as const;

export function getRuntimeStatusText(): string {
  return "Runtime ready";
}

export function renderApp(root: HTMLElement): void {
  root.innerHTML = `
    <main class="app-shell">
      <section class="status-panel" aria-labelledby="app-title">
        <p class="eyebrow">Local desktop shell</p>
        <h1 id="app-title">Cognitive Fingerprint</h1>
        <p class="status">${getRuntimeStatusText()}</p>
      </section>
    </main>
  `;
}
