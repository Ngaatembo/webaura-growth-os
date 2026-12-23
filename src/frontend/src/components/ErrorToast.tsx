import { useEffect, useState } from 'react';

const EVENT = 'webaura:error';

export const showError = (message: string) => window.dispatchEvent(new CustomEvent(EVENT, { detail: message }));

export function ErrorToast() {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const listen = (event: Event) => setMessage((event as CustomEvent<string>).detail);
    window.addEventListener(EVENT, listen);
    return () => window.removeEventListener(EVENT, listen);
  }, []);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 8000);
    return () => clearTimeout(timer);
  }, [message]);

  if (!message) return null;
  return (
    <div role="alert" className="fixed bottom-6 right-6 z-50 max-w-md alert alert-danger animate-slide-in">
      {message}
    </div>
  );
}
