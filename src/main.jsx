
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

import { Toaster } from 'react-hot-toast'
import { SidebarProvider } from './component/SidebarContext.jsx'

// New Local Sync Provider
import { SchoolDataProvider } from './context/SchoolDataProvider.jsx'

// GLOBAL SCROLL FIX
document.addEventListener("wheel", (event) => {
  if (
    document.activeElement &&
    document.activeElement.type === "number"
  ) {
    document.activeElement.blur()
  }
}, { passive: false })

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Toaster position="top-center" />

    <SchoolDataProvider>
      <SidebarProvider>
        <App />
      </SidebarProvider>
    </SchoolDataProvider>

  </StrictMode>,
)
