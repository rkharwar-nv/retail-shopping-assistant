// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useState } from "react";
import { tryOnHealthUrl } from "./config";

let check: Promise<boolean> | null = null;

/** One health check per page load, shared by every try-on button. */
export const checkTryOnAvailable = (): Promise<boolean> => {
  check ??= fetch(tryOnHealthUrl(), { cache: "no-store" })
    .then((response) => (response.ok ? response.json() : null))
    .then((health) => Boolean(health?.ok && health?.runtime_loaded))
    .catch(() => false);
  return check;
};

/** For tests: forget the cached result. */
export const resetTryOnAvailable = (): void => {
  check = null;
};

/** Whether the try-on server is reachable with its model loaded. */
export const useTryOnAvailable = (): boolean => {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    checkTryOnAvailable().then((result) => {
      if (!cancelled) setAvailable(result);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return available;
};
