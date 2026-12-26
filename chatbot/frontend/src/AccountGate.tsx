import { lazy, Suspense, useEffect, useState } from 'react'
import { ClerkProvider, SignIn, SignUp, useAuth } from '@clerk/react'
import { request } from './chat/api'
import { demo } from './chat/useChats'
import { CityGate } from './chat/CityGate'

const App = lazy(() => import('./App'))

function AccountLoading() {
  return <div className="auth-loading" role="status" aria-label="Loading AgroChatbot" />
}

export function AccountGate() {
  return <Suspense fallback={<AccountLoading />}><Session /></Suspense>
}

function Session() {
  const [key, setKey] = useState<string>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (demo) return
    request<{publishableKey: string}>('/config')
      .then(result => setKey(result.publishableKey))
      .catch(() => setFailed(true))
  }, [])
  if (demo || key === '') return <App />
  if (failed) return <p role="alert" className="p-6">The chat service is unavailable. Reload to try again. <a className="underline" href="/?demo">Open offline demo</a></p>
  if (!key) return <AccountLoading />
  return (
    <ClerkProvider publishableKey={key} signInUrl="/" signUpUrl="/?auth=signup" appearance={{
      variables: {
        colorPrimary: 'var(--primary)',
        colorPrimaryForeground: 'var(--primary-foreground)',
        colorBackground: 'var(--card)',
        colorForeground: 'var(--foreground)',
        colorMutedForeground: 'var(--muted-foreground)',
        colorInput: 'var(--card)',
        colorInputForeground: 'var(--foreground)',
        colorRing: 'var(--ring)',
        fontFamily: "'Schibsted Grotesk Variable', sans-serif",
        borderRadius: 'var(--radius)',
      },
      elements: {
        socialButtonsBlockButton: {
          backgroundColor: 'var(--card)',
          border: '1px solid var(--border)',
          boxShadow: 'none',
          '&:hover': { backgroundColor: 'var(--accent)' },
        },
        footerActionLink: { color: 'var(--primary)' },
      },
    }}>
      <SignedApp />
    </ClerkProvider>
  )
}

function SignedApp() {
  const { isLoaded, isSignedIn, userId, getToken } = useAuth()
  if (!isLoaded) return <AccountLoading />
  if (!isSignedIn) {
    // Keep Clerk's hash available for verification steps on either screen.
    const signingUp = new URLSearchParams(window.location.search).get('auth') === 'signup'
    return (
      <main className="grid min-h-dvh place-items-center px-3 py-6">
        {signingUp
          ? <SignUp routing="hash" fallback={<AccountLoading />} />
          : <SignIn routing="hash" fallback={<AccountLoading />} />}
      </main>
    )
  }
  return <CityGate key={userId} token={getToken}><App userId={userId} token={getToken} /></CityGate>
}
