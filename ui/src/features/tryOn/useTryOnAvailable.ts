// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useState } from "react";
import { tryOnHealthUrl } from "./config";

/** Whether the try-on server is reachable with its model loaded. Checked once per page load. */
export const useTryOnAvailable = (): boolean => {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(tryOnHealthUrl(), { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((health) => {
        if (!cancelled) setAvailable(Boolean(health?.ok && health?.runtime_loaded));
      })
      .catch(() => {
        if (!cancelled) setAvailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return available;
};
