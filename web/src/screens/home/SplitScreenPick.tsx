// Split screen on Home (owner request, 2026-12-13): a switch, off by default. Ticked, the owner picks which game it
// is (Subway Surfers, Minecraft parkour or Other with its name) and adds their own game video, which goes up at once.
// A video dropped on this box is the game video, never the job's main video (the card's own drop skips
// [data-split-drop]). The rules live in lib/splitScreen.ts.
import { useEffect, useId, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { api } from "../../api/index.ts";
import { friendlyMessage } from "../../api/errors.ts";
import { putFile } from "../../api/upload.ts";
import type { SplitGame } from "../../api/types.ts";
import { DropOverlay } from "../../components/DropOverlay.tsx";
import { Icon } from "../../components/Icon.tsx";
import { useToast } from "../../components/Toasts.tsx";
import { ActGlyph, Button, Progress, Segmented } from "../../components/ui.tsx";
import { burst, centerOf } from "../../lib/confetti.ts";
import { isVideoFile, videoType } from "../../lib/drops.ts";
import { bytes } from "../../lib/format.ts";
import { useAction } from "../../lib/motion.ts";
import { GAME_NAME_MAX, GAMES, type SplitState } from "../../lib/splitScreen.ts";
import { useFileDrop } from "../../lib/useFileDrop.ts";
import "../../styles/split-screen.css";

const MAX_UPLOAD = 5 * 1024 ** 3;
const NOT_VIDEO = "That is not a video. Pick an MP4, MOV or WebM.";

export function SplitScreenPick({
  value,
  onChange,
  locked,
}: {
  value: SplitState;
  onChange: Dispatch<SetStateAction<SplitState>>;
  /** The job is being made: nothing here changes. */
  locked: boolean;
}) {
  const id = useId();
  const toast = useToast();
  const [progress, setProgress] = useState<number | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const zone = useRef<HTMLLabelElement>(null);
  const uploadAct = useAction("upload");
  const removeAct = useAction("remove");

  // Leaving Home stops the game video going up, like the main video.
  useEffect(
    () => () => {
      abort.current?.abort();
    },
    [],
  );

  async function upload(file: File) {
    if (locked || progress !== null) return;
    setError(null);
    if (!isVideoFile(file)) {
      setError(NOT_VIDEO);
      uploadAct.fail();
      return;
    }
    if (file.size > MAX_UPLOAD) {
      setError(`That file is ${bytes(file.size)}. Videos can be up to 5 GB.`);
      uploadAct.fail();
      return;
    }
    uploadAct.play();
    const ctl = new AbortController();
    abort.current = ctl;
    setName(file.name);
    setProgress(0);
    onChange((s) => ({ ...s, video: null, uploading: true }));
    try {
      const up = await api().createUpload({ filename: file.name, contentType: videoType(file), size: file.size });
      if (ctl.signal.aborted) throw new DOMException("Upload canceled", "AbortError");
      await putFile(up, file, setProgress, ctl.signal);
      if (ctl.signal.aborted) return;
      onChange((s) => ({ ...s, video: { key: up.key, filename: file.name }, uploading: false }));
      // A game video that went up is a win.
      burst(centerOf(zone.current), 60);
      toast.success("Game video added!");
    } catch (e) {
      if (ctl.signal.aborted || (e as DOMException)?.name === "AbortError") {
        onChange((s) => ({ ...s, uploading: false }));
        return;
      }
      onChange((s) => ({ ...s, uploading: false }));
      setError(friendlyMessage(e));
      uploadAct.fail({ sound: false });
    } finally {
      if (abort.current === ctl) {
        abort.current = null;
        setProgress(null);
      }
    }
  }

  function cancel() {
    abort.current?.abort();
    abort.current = null;
    setProgress(null);
    setName(null);
    onChange((s) => ({ ...s, uploading: false }));
  }

  const busy = progress !== null;
  const drop = useFileDrop({
    scope: "element",
    enabled: value.on,
    checkFile: (f) => (isVideoFile(f) ? null : NOT_VIDEO),
    wrongThing: NOT_VIDEO,
    busy: locked ? "Wait a moment." : busy ? "Your game video is still going up." : null,
    onFiles: (files) => void upload(files[0]!),
  });

  function setGame(game: SplitGame) {
    onChange((s) => ({ ...s, game }));
  }

  return (
    <div className={`field split${value.on ? " is-on" : ""}`}>
      {/* One wide pill, its words and its switch together: a tap anywhere on it ticks it. The Ask launcher never rests
          on it (data-ask-avoid, §79 E10): on a phone it moves out of the way. */}
      <button
        type="button"
        role="switch"
        data-ask-avoid=""
        className="split__chip"
        aria-checked={value.on}
        aria-disabled={locked || undefined}
        onClick={() => {
          if (locked) return;
          const on = !value.on;
          if (!on && abort.current) cancel();
          onChange((s) => ({ ...s, on }));
        }}
      >
        <span className="split__chip-word">Split screen</span>
        <span className="switch" aria-hidden="true">
          <span className="switch__thumb" />
        </span>
      </button>
      {value.on ? (
        <div className="split__more">
          <p className="split__what">Your clip on top, a game below.</p>
          <fieldset className="field field--inline">
            <legend className="field__label">Which game?</legend>
            <Segmented<SplitGame | "">
              label="Which game?"
              value={value.game ?? ""}
              onChange={(g) => g && setGame(g)}
              options={GAMES.map((g) => ({ value: g.value, label: g.label }))}
            />
          </fieldset>
          {value.game === "other" ? (
            <div className="field">
              <label className="field__label" htmlFor={`${id}-name`}>
                Game name
              </label>
              <input
                id={`${id}-name`}
                className="input split__name"
                type="text"
                autoComplete="off"
                maxLength={GAME_NAME_MAX}
                placeholder="Like GTA 5 driving"
                value={value.gameName}
                disabled={locked}
                onChange={(e) => {
                  const gameName = e.target.value;
                  onChange((s) => ({ ...s, gameName }));
                }}
              />
            </div>
          ) : null}
          <div className="field">
            <span className="field__label" id={`${id}-vl`}>
              Add your game video
            </span>
            <div className={`drop-host split__drop${drop.over ? " is-over" : ""}`} data-split-drop="" {...drop.bind}>
              {value.video && !busy ? (
                <div className="dropzone has-file split__file">
                  <Icon name="checkCircle" size={28} />
                  <span className="dropzone__text">
                    <strong className="user-text">{value.video.filename}</strong>
                    <span>Game video added</span>
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="x"
                    act={removeAct}
                    disabled={locked}
                    onClick={() => {
                      setName(null);
                      onChange((s) => ({ ...s, video: null }));
                    }}
                  >
                    Remove
                  </Button>
                </div>
              ) : (
                <label
                  ref={zone}
                  className={`dropzone${busy ? " has-file is-locked" : ""}${error ? " is-bad" : ""}`}
                  onClick={(e) => {
                    if (!busy && !locked) return;
                    e.preventDefault();
                  }}
                >
                  <input
                    type="file"
                    accept="video/*"
                    className="sr-only"
                    aria-labelledby={`${id}-vl`}
                    aria-describedby={`${id}-vs`}
                    disabled={busy || locked}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      // Cleared, so the same video can be picked again after a Remove.
                      e.target.value = "";
                      if (f) void upload(f);
                    }}
                  />
                  <ActGlyph act={uploadAct}>
                    <Icon name={busy ? "file" : "upload"} size={28} />
                  </ActGlyph>
                  <span className="dropzone__text">
                    {busy && name ? (
                      <>
                        <strong className="user-text">{name}</strong>
                        <span>Uploading… {Math.round(progress * 100)}%</span>
                      </>
                    ) : (
                      <>
                        <strong>Tap to choose your game video</strong>
                        <span>
                          <span className="dropzone__or-drop">Or drop it here. </span>MP4, MOV or WebM
                        </span>
                      </>
                    )}
                  </span>
                </label>
              )}
              <DropOverlay drop={drop} scope="element" words={{ file: "Drop your game video", busy: "Wait a moment." }} icon={<Icon name="film" size={36} />} />
            </div>
            {busy ? (
              <div className="upload-progress">
                <Progress value={progress} label="Game video upload" />
                <Button size="sm" variant="ghost" icon="x" act="clear" onClick={cancel}>
                  Cancel
                </Button>
              </div>
            ) : null}
            <p className={`field__status${error || drop.refused ? " is-bad" : ""}`} id={`${id}-vs`} aria-live="polite">
              {error || drop.refused ? (
                <>
                  <Icon name="alert" size={18} />
                  <span>{error ?? drop.refused}</span>
                </>
              ) : null}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
