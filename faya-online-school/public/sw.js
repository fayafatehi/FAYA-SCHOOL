// FAYA Online School service worker: web push notifications (P8-04).
// Plain ES5-style script served from /sw.js — no imports, no build step.
// Push payloads are JSON: { title, body, url?, tag? } (see src/lib/push-util.ts).

var ICON_PATH = "/icon.png"
var iconChecked = false
var hasIcon = false

// Include the notification icon only when the asset actually exists.
function checkIcon() {
  if (iconChecked) return Promise.resolve(hasIcon)
  return fetch(ICON_PATH, { method: "HEAD" })
    .then(function (res) {
      iconChecked = true
      hasIcon = !!res.ok
      return hasIcon
    })
    .catch(function () {
      iconChecked = true
      hasIcon = false
      return false
    })
}

self.addEventListener("install", function () {
  self.skipWaiting()
})

self.addEventListener("activate", function (event) {
  event.waitUntil(self.clients.claim())
})

self.addEventListener("push", function (event) {
  var data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch (e) {
    data = { title: event.data ? event.data.text() : "" }
  }
  event.waitUntil(
    checkIcon().then(function (withIcon) {
      var options = {
        body: typeof data.body === "string" ? data.body : "",
        tag: typeof data.tag === "string" ? data.tag : undefined,
        data: { url: typeof data.url === "string" && data.url ? data.url : "/" },
        dir: "auto",
      }
      if (withIcon) options.icon = ICON_PATH
      return self.registration.showNotification(
        typeof data.title === "string" && data.title ? data.title : "FAYA School",
        options
      )
    })
  )
})

self.addEventListener("notificationclick", function (event) {
  event.notification.close()
  var url = (event.notification.data && event.notification.data.url) || "/"
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (clientList) {
      for (var i = 0; i < clientList.length; i++) {
        var client = clientList[i]
        if (client.url.indexOf(url) !== -1 && "focus" in client) return client.focus()
      }
      if (self.clients.openWindow) return self.clients.openWindow(url)
      return undefined
    })
  )
})
