/** How to open the home on a phone and turn alerts on there. The home, the app and the guides all say exactly this. */
export const ON_PHONE = {
  iphone: [
    "Open your home's address in Safari itself. A link tapped in another app often opens inside that app, and there it doesn't work.",
    "In the bar with the address, tap the menu button: a small page or three dots. Then tap Share. On some iPhones Share is right in that bar, a square with an arrow.",
    "Scroll down and tap Add to Home Screen. If it isn't there, tap Edit Actions at the very bottom and add it.",
    "If you see Open as Web App, turn it on. Then tap Add.",
    "Open Ringkeeper Agents from the Home Screen, because alerts only work from there. Sign in with your home's password. It may ask again.",
  ],
  android: [
    "Open your home's address in Chrome and sign in with your home's password.",
    "If you like, tap Add to Home screen in Chrome's menu. Alerts also work without it.",
  ],
  alerts: [
    "In your home, scroll down to Alerts and tap Turn on alerts on this device.",
    "When the phone asks, tap Allow.",
    "Tap Send a test next to this phone. The alert says: Alerts work on this device.",
  ],
};

/** For the user's AI app. Nothing in it is secret. */
export const PHONE_FOR_AI = "Help me open my Ringkeeper Agents home on my phone and turn on alerts there. My home is ready, so skip the rest.";
