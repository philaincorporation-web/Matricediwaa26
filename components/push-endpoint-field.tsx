"use client";

import { useEffect, useState } from "react";

/**
 * Champ caché du formulaire de déconnexion : l'adresse push de cet appareil, pour qu'il cesse
 * de recevoir les notifications du compte une fois déconnecté.
 */
export function PushEndpointField() {
  const [endpoint, setEndpoint] = useState("");
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let cancelled = false;
    navigator.serviceWorker.getRegistration().then(async (reg) => {
      const sub = await reg?.pushManager.getSubscription();
      if (!cancelled && sub) setEndpoint(sub.endpoint);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return <input type="hidden" name="pushEndpoint" value={endpoint} />;
}
