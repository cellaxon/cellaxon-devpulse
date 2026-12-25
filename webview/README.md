# DevPulse webview

The React dashboard shown in the Repository Statistics panel.

- It has no access to Git or the file system. Data arrives from the extension host as versioned messages defined in `packages/dashboard-contract`.
- Text is translated with the English sentence as the key (`src/localization.tsx`).
- `src/demo-state.ts` holds made-up data for tests and the Vite development server.

Run commands from the repository root: `npm run build:webview` builds to `dist/webview`, and `npm test` includes the component tests. See the [development guide](../docs/guide/VSCODE-EXTENSION-DEVELOPMENT.md).
