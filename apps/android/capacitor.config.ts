import type { CapacitorConfig } from '@capacitor/cli';

/* ── The Driver App as a native Android app ─────────────────────────
   A Capacitor shell that opens the LIVE site from Render, exactly as
   the Play Store wrapper does, so every deploy reaches the installed
   app on its next open — plus the one thing a web app cannot do:
   background GPS while on duty (@capacitor-community/background-
   geolocation runs a foreground service, so fixes keep coming with
   WhatsApp in front or the screen locked).

   appId is the Play Store wrapper's package name, so this build can be
   uploaded as an update of the same listing — signed with the key Play
   knows for it. */
const config: CapacitorConfig = {
  appId: 'com.onrender.puriflow_logistics.twa',
  appName: 'Puriflow Logistics',
  /* The built web app is copied in for completeness; with server.url set
     the app opens the live site instead. */
  webDir: '../web/dist',
  server: {
    url: process.env.PURIFLOW_WEB_URL || 'https://puriflow-logistics.onrender.com',
    cleartext: false
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#0C4265'
  }
};

export default config;
