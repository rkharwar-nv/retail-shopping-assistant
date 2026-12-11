// SPDX-FileCopyrightText: Copyright (c) 2025 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Main entry point for the Shopping Assistant UI
 */

import React, { Suspense, lazy } from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import "./chatbox.css";
import App from "./App";

// Loaded only at /voice, so the chat page does not download the WebRTC client.
const KioskPage = lazy(() => import("./features/kiosk/KioskPage"));
const isKiosk = /^\/voice\/?$/.test(window.location.pathname);

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);
root.render(
  <React.StrictMode>
    {isKiosk ? (
      <Suspense fallback={null}>
        <KioskPage />
      </Suspense>
    ) : (
      <App />
    )}
  </React.StrictMode>
);
