'use client';

import dynamic from 'next/dynamic';
import { useTheme } from 'next-themes';
import { useEffect, useState } from 'react';
import type { EmojiClickData } from 'emoji-picker-react';
import { Theme, EmojiStyle } from 'emoji-picker-react';

const EmojiPicker = dynamic(() => import('emoji-picker-react'), { ssr: false });

interface ChatEmojiPickerProps {
  onEmojiSelect: (emoji: string) => void;
}

export function ChatEmojiPicker({ onEmojiSelect }: ChatEmojiPickerProps) {
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <div
        className="h-[min(50vh,380px)] w-[min(100vw-2rem,320px)] max-w-[320px] animate-pulse rounded-lg bg-muted"
        aria-hidden
      />
    );
  }

  return (
    <EmojiPicker
      onEmojiClick={(emojiData: EmojiClickData) => onEmojiSelect(emojiData.emoji)}
      theme={resolvedTheme === 'dark' ? Theme.DARK : Theme.LIGHT}
      emojiStyle={EmojiStyle.NATIVE}
      width={320}
      height={380}
      searchPlaceHolder="Search emoji..."
      lazyLoadEmojis
      previewConfig={{ showPreview: true }}
    />
  );
}
