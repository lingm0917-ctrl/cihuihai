import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "xyz.lifemuseum.cihuihai",
  appName: "词汇海",
  webDir: "dist",
  android: {
    allowMixedContent: false,
    backgroundColor: "#F2F2F7"
  },
  server: {
    androidScheme: "https"
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 850,
      backgroundColor: "#F7F8FA",
      androidScaleType: "CENTER_CROP",
      showSpinner: false
    },
    StatusBar: {
      overlaysWebView: false,
      style: "LIGHT",
      backgroundColor: "#F2F2F7"
    }
  }
};

export default config;
