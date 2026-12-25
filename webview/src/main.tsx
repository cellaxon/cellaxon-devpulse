import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@vscode/codicons/dist/codicon.css'
import './index.css'
import App from './App.tsx'

const previewParameters = new URLSearchParams(window.location.search)
if (import.meta.env.DEV) {
  const previewTheme = previewParameters.get('theme')
  if (previewTheme === 'light') document.body.classList.add('vscode-light')
  if (previewTheme === 'dark') document.body.classList.add('vscode-dark')
  if (previewTheme === 'high-contrast') document.body.classList.add('vscode-high-contrast')
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
