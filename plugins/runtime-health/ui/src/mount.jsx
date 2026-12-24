import React from "react";
import { createRoot } from "react-dom/client";
import { setup as createApp } from "./app.jsx";

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("[runtime-health] render failed", error, info);
  }

  render() {
    if (this.state.error) {
      return React.createElement(
        "div",
        {
          role: "alert",
          style: {
            margin: "auto",
            maxWidth: 560,
            padding: 24,
            color: "var(--fn-text-primary)",
            background: "var(--fn-surface)",
            border: "1px solid var(--fn-card-border-normal)",
            borderRadius: "var(--fn-card-radius)",
            lineHeight: 1.7,
          },
        },
        React.createElement("div", { style: { fontWeight: 600, marginBottom: 8 } }, "运行健康加载失败 / Runtime Health failed to render"),
        React.createElement("div", { style: { color: "var(--fn-text-secondary)" } }, "请刷新页面重试。如果仍然失败，请把浏览器控制台错误反馈给插件作者。 / Refresh to retry. If it keeps failing, report the browser console error to the plugin author."),
      );
    }
    return this.props.children;
  }
}

/**
 * Octop's Apps loader renders this component with its own React copy. Keep the
 * boundary hook-free and let a separate React root own the plugin UI, so this
 * bundle works even when the host has not exposed window.__OCTOP_REACT__ yet.
 */
export function setup(host) {
  const App = createApp(host);
  return class RuntimeHealthMount extends React.Component {
    componentDidMount() {
      this._root = createRoot(this._container);
      this._root.render(
        React.createElement(AppErrorBoundary, null, React.createElement(App, { host })),
      );
    }

    componentWillUnmount() {
      if (this._root) this._root.unmount();
      this._root = null;
    }

    render() {
      return React.createElement("div", {
        style: { width: "100%", height: "100%", display: "flex", flexDirection: "column" },
        ref: (node) => { this._container = node; },
      });
    }
  };
}
