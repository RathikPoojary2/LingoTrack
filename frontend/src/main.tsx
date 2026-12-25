import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/ui.css'
import './styles/pages.css'
import './styles/legal.css'
import './styles/native-startup.css'
import './styles/game.css'
import './styles/fantasy.css'
import './styles/hero-gravity.css'
import './styles/speaking.css'
import './styles/sky-kingdom.css'
import './styles/assistant.css'
import './styles/admin.css'
import './styles/admin-ops.css'
import App from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
