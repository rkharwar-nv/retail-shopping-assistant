// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import React from "react";
import { VolumeOff as VolumeOffIcon, VolumeUp as VolumeUpIcon } from "@mui/icons-material";

import { setReadAloud, speechOutputSupported, useReadAloud } from "./readAloud";
import "./speech.css";

/** Turns reading replies aloud on and off. Renders nothing where the browser can't speak. */
export const ReadAloudButton: React.FC<{ className?: string }> = ({ className = "" }) => {
  const on = useReadAloud();
  if (!speechOutputSupported()) return null;

  const label = on ? "Stop reading replies aloud" : "Read replies aloud";
  return (
    <button
      type="button"
      className={`${className} read-aloud-button${on ? " read-aloud-button--on" : ""}`}
      onClick={() => setReadAloud(!on)}
      aria-label={label}
      aria-pressed={on}
      title={label}
    >
      {on ? <VolumeUpIcon fontSize="small" /> : <VolumeOffIcon fontSize="small" />}
    </button>
  );
};
