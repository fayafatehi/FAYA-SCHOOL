import type { MetadataRoute } from "next"

/** Name, colours and icons used when the app is added to a home screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FAYA Online School",
    short_name: "FAYA",
    start_url: "/portal",
    display: "browser",
    background_color: "#EEF3F2",
    theme_color: "#0B4F4A",
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  }
}
