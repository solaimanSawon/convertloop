// Embeddable chat widget loader.
// Usage on any website:
//   <script src="https://your-convertloop.app/widget.js" data-brand="your-slug" data-key="..." async></script>
// It adds a floating chat button that opens the brand's chat page in an iframe.
export async function GET(request) {
  const origin = new URL(request.url).origin;
  const js = `(function () {
  var script = document.currentScript;
  var slug = script && script.getAttribute("data-brand");
  if (!slug) return;
  var base = ${JSON.stringify(origin)};
  var button = document.createElement("button");
  button.textContent = "Chat with us";
  button.setAttribute("aria-label", "Open chat");
  button.style.cssText =
    "position:fixed;right:20px;bottom:20px;z-index:99999;background:#b08d57;color:#fff;" +
    "border:none;border-radius:999px;padding:12px 20px;font-size:15px;font-weight:600;" +
    "cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.35);font-family:sans-serif";
  var frame = document.createElement("iframe");
  frame.src = base + "/chat/" + encodeURIComponent(slug) + "?embed=1";
  frame.title = "Chat";
  frame.style.cssText =
    "position:fixed;right:20px;bottom:76px;z-index:99999;width:min(380px,calc(100vw - 40px));" +
    "height:min(560px,calc(100vh - 110px));border:1px solid #2e363b;border-radius:14px;" +
    "background:#14181a;display:none;box-shadow:0 8px 32px rgba(0,0,0,.45)";
  button.addEventListener("click", function () {
    var open = frame.style.display !== "none";
    frame.style.display = open ? "none" : "block";
    button.textContent = open ? "Chat with us" : "Close chat";
  });
  document.body.appendChild(frame);
  document.body.appendChild(button);
})();`;
  return new Response(js, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
