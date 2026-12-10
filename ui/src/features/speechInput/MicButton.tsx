// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import React from "react";
import { toast } from "react-toastify";
import { Mic as MicIcon, Stop as StopIcon } from "@mui/icons-material";

import { SPEECH_INPUT } from "./config";
import { useSpeechInput } from "./useSpeechInput";
import "./speechInput.css";

interface MicButtonProps {
  /** Receives the words so far, to show in the message box. */
  onText: (text: string) => void;
  /** Receives the finished message, to send it. */
  onSend: (text: string) => void;
  disabled?: boolean;
  className?: string;
}

/** Talk instead of typing. Renders nothing where the browser can't recognise speech. */
export const MicButton: React.FC<MicButtonProps> = ({ onText, onSend, disabled, className = "" }) => {
  const { supported, listening, start, stop } = useSpeechInput({
    onText,
    onDone: (text) => {
      if (SPEECH_INPUT.autoSend) onSend(text);
    },
    onError: (message) => toast.error(message),
  });

  if (!supported) return null;

  return (
    <button
      type="button"
      className={`${className} mic-button${listening ? " mic-button--listening" : ""}`}
      onClick={listening ? stop : start}
      disabled={disabled && !listening}
      aria-label={listening ? "Stop listening" : "Speak your message"}
      aria-pressed={listening}
      title={listening ? "Listening... click to stop" : "Speak your message"}
    >
      {listening ? <StopIcon fontSize="small" /> : <MicIcon fontSize="small" />}
    </button>
  );
};
