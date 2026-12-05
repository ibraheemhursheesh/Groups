"use client";

import { useEffect, useRef } from "react";
import videojs from "video.js";
import "video.js/dist/video-js.css";
import type { PostVideo as PostVideoData } from "@groupss/shared/media";

type Player = ReturnType<typeof videojs>;

const SEEK_SECONDS = 5;

/**
 * Adds a "back 5s" / "forward 5s" pair to the control bar, just after the play
 * toggle. Video.js has no built-in skip buttons, so we subclass its Button.
 */
function addSeekButtons(player: Player) {
  const Button = videojs.getComponent("Button") as any;

  const makeButton = (delta: number, label: string, glyph: string) => {
    const button = new Button(player, {});
    button.controlText(label);
    button.addClass("vjs-seek-button");
    const span = document.createElement("span");
    span.setAttribute("aria-hidden", "true");
    span.textContent = glyph;
    span.style.fontSize = "1.1em";
    span.style.fontWeight = "600";
    button.el().appendChild(span);
    button.on("click", () => {
      const current = player.currentTime() ?? 0;
      const duration = player.duration() ?? Number.POSITIVE_INFINITY;
      player.currentTime(Math.min(Math.max(current + delta, 0), duration));
    });
    return button;
  };

  // Index 1 puts them right after the play/pause toggle. controlBar isn't on
  // the public Player type, hence the cast.
  const controlBar = (player as any).controlBar;
  controlBar.addChild(makeButton(-SEEK_SECONDS, "Back 5 seconds", "«5"), {}, 1);
  controlBar.addChild(makeButton(SEEK_SECONDS, "Forward 5 seconds", "5»"), {}, 2);
}

export function PostVideo({ video }: { video: PostVideoData }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<Player | null>(null);

  const isHls = !!video.hls;
  const src = video.hls ?? video.src;
  const type = isHls ? "application/x-mpegurl" : video.type || "video/mp4";

  useEffect(() => {
    if (playerRef.current || !containerRef.current) return;

    // Video.js wants a fresh <video-js> element it fully owns; React just holds
    // the container around it. Registered as a custom element when video.js is
    // imported.
    const videoEl = document.createElement("video-js");
    videoEl.classList.add("vjs-big-play-centered");
    containerRef.current.appendChild(videoEl);

    const player = (playerRef.current = videojs(videoEl, {
      controls: true,
      preload: "metadata",
      fluid: true,
      playsinline: true,
      playbackRates: [0.5, 1, 1.5, 2],
      poster: video.poster,
      sources: [{ src, type }],
      controlBar: { volumePanel: { inline: false } },
    }));

    addSeekButtons(player);

    return () => {
      const p = playerRef.current;
      playerRef.current = null;
      if (p && !p.isDisposed()) p.dispose();
    };
    // Init once per mount; a src change remounts via the key in the feed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (video.status === "processing") {
    return (
      <div className="flex aspect-video w-full items-center justify-center rounded-lg border bg-muted text-sm text-muted-foreground">
        Processing video…
      </div>
    );
  }

  if (video.status === "failed") {
    return (
      <div className="flex aspect-video w-full items-center justify-center rounded-lg border bg-muted text-sm text-muted-foreground">
        This video could not be processed.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border" data-vjs-player>
      <div ref={containerRef} />
    </div>
  );
}
