import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Edit3,
  Heart,
  Maximize2,
  Play,
  Plus,
  Power,
  Shield,
  Square,
  Trash2,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { PlaybackEngine, type PlaybackSnapshot } from '../../player/PlaybackEngine';
import { CaptureError, captureFromImage, captureFromVideo } from '../../recording/capture';
import { setCameraDraft } from '../../nav/drafts';
import { redactUrl } from '../../security/cryptoVault';
import type { CameraSource } from '../../types/media';
import { LiveImage, type LiveImageHandle } from '../media/LiveImage';
import { RecordButton } from '../recording/RecordButton';
import { MediaArtwork } from '../ui/MediaArtwork';

type GridLayout = 1 | 2 | 4 | 9 | 16;

interface CameraTileProps {
  camera: CameraSource;
  active: boolean;
  canMoveLeft: boolean;
  canMoveRight: boolean;
  onToggleConnect: () => void;
  onEnlarge: () => void;
  onFullscreenPlayer: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onToggleFavorite: () => void;
  onMove: (dir: -1 | 1) => void;
}

const CameraTile: React.FC<CameraTileProps> = ({
  camera,
  active,
  canMoveLeft,
  canMoveRight,
  onToggleConnect,
  onEnlarge,
  onFullscreenPlayer,
  onEdit,
  onDelete,
  onToggleFavorite,
  onMove,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const imageRef = useRef<LiveImageHandle | null>(null);
  const engineRef = useRef<PlaybackEngine | null>(null);
  const [snap, setSnap] = useState<PlaybackSnapshot | null>(null);
  const [imageCors, setImageCors] = useState(false);
  const isImage = camera.connectionType === 'mjpeg' || camera.connectionType === 'snapshot';

  useEffect(() => {
    if (!active) {
      if (engineRef.current) {
        engineRef.current.destroy();
        engineRef.current = null;
      }
      setSnap(null);
      return;
    }

    if (isImage) {
      return;
    }

    const engine = new PlaybackEngine();
    engineRef.current = engine;
    const unsub = engine.subscribe(setSnap);
    if (videoRef.current) {
      engine.attachVideoElement(videoRef.current);
      engine.toggleMute(); // multi-grid defaults muted to avoid audio overlap
    }

    const formatHint =
      camera.connectionType === 'hls'
        ? 'hls'
        : camera.connectionType === 'webrtc'
        ? 'webrtc'
        : camera.connectionType === 'mpegts'
        ? 'mpegts'
        : 'rtsp';

    void engine.load({
      id: camera.id,
      kind: 'camera',
      sourceId: camera.id,
      title: camera.name,
      subtitle: camera.connectionType.toUpperCase(),
      streamUrl: camera.address,
      formatHint,
      gatewayUrl: camera.gatewayUrl,
      isLive: true,
    });

    return () => {
      unsub();
      engine.destroy();
      engineRef.current = null;
    };
  }, [active, camera.id, camera.address, camera.connectionType, camera.gatewayUrl, camera.name, isImage]);

  useEffect(() => {
    if (!active) setImageCors(false);
  }, [active]);

  const isRtspWithoutGateway =
    camera.connectionType === 'rtsp_gateway' && !camera.gatewayUrl;

  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-white/[0.08] bg-surface">
      {/* Tile Video / Preview */}
      <div className="relative aspect-video w-full bg-canvas">
        {active ? (
          isImage ? (
            <LiveImage
              ref={imageRef}
              src={camera.address}
              alt={camera.name}
              mode={camera.connectionType === 'snapshot' ? 'snapshot' : 'mjpeg'}
              refreshSeconds={camera.snapshotSeconds ?? 2}
              cors={imageCors}
              className="h-full w-full object-cover"
            />
          ) : (
            <>
              <video
                ref={videoRef}
                muted
                playsInline
                className="h-full w-full object-cover"
              />
              {(snap?.status === 'loading' || snap?.status === 'buffering') && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs text-label">
                  Connecting to {camera.connectionType.toUpperCase()} feed...
                </div>
              )}
              {(snap?.status === 'failed' ||
                snap?.status === 'gateway_required' ||
                snap?.status === 'unsupported') && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/85 p-4 text-center">
                  <AlertTriangle className="h-5 w-5 text-amber-400" />
                  <p className="mt-2 text-xs font-medium text-label">
                    {snap.status === 'gateway_required'
                      ? 'RTSP Gateway Required'
                      : 'Stream Unavailable'}
                  </p>
                  <p className="mt-1 max-w-xs text-[11px] text-label-2">
                    {snap.errorMessage}
                  </p>
                </div>
              )}
            </>
          )
        ) : (
          <div className="relative h-full w-full">
            <MediaArtwork
              src={camera.previewImage}
              alt={camera.name}
              kind="backdrop"
              className="h-full w-full object-cover opacity-55"
            />
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 p-3 text-center">
              {isRtspWithoutGateway ? (
                <>
                  <AlertTriangle className="h-5 w-5 text-amber-400" />
                  <p className="mt-1.5 text-xs font-medium text-label">
                    RTSP requires HLS / WebRTC gateway
                  </p>
                  <button
                    type="button"
                    onClick={onEdit}
                    className="mt-2 rounded-md border border-white/15 bg-elevated px-3 py-1.5 text-xs font-medium text-label hover:bg-hover"
                  >
                    Configure Gateway URL
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={onToggleConnect}
                  className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white hover:bg-accent-pressed"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>Connect Stream</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Top Corner Status Strip */}
        <div className="absolute left-2.5 top-2.5 flex items-center gap-2 rounded bg-black/75 px-2 py-1 text-[11px] text-label">
          <span className="font-medium">{camera.connectionType.replace('_', ' ').toUpperCase()}</span>
          <span aria-hidden="true">·</span>
          <span className={active && snap?.status === 'playing' ? 'text-emerald-400' : 'text-label-2'}>
            {active
              ? isImage || snap?.status === 'playing'
                ? 'Live'
                : snap?.status || 'Active'
              : 'Standby'}
          </span>
        </div>

        {/* Enlarge & Fullscreen Quick Actions */}
        <div className="absolute right-2.5 top-2.5 flex items-center gap-1">
          <button
            type="button"
            onClick={onEnlarge}
            title="Focus in single view"
            className="flex h-7 w-7 items-center justify-center rounded bg-black/75 text-label hover:bg-accent"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Tile Footer Controls */}
      <div className="flex items-center justify-between gap-2 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-label">{camera.name}</p>
          <p className="truncate font-[var(--font-mono)] text-[11px] text-label-3">
            {redactUrl(camera.address)}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {canMoveLeft && (
            <button
              type="button"
              onClick={() => onMove(-1)}
              aria-label={`Move ${camera.name} earlier`}
              className="flex h-7 w-7 items-center justify-center rounded text-label-2 hover:bg-white/5 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          )}
          {canMoveRight && (
            <button
              type="button"
              onClick={() => onMove(1)}
              aria-label={`Move ${camera.name} later`}
              className="flex h-7 w-7 items-center justify-center rounded text-label-2 hover:bg-white/5 hover:text-white"
            >
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onToggleFavorite}
            aria-label="Toggle favorite"
            className="flex h-7 w-7 items-center justify-center rounded text-label-2 hover:bg-white/5 hover:text-amber-400"
          >
            <Heart className={`h-3.5 w-3.5 ${camera.favorite ? 'fill-amber-400 text-amber-400' : ''}`} />
          </button>
          {active && (
            <RecordButton
              title={camera.name}
              sourceKind="camera"
              sourceId={camera.id}
              sourceLabel={camera.name}
              unavailableReason={camera.connectionType === 'rtsp_gateway' && !camera.gatewayUrl ? 'Add a gateway address first.' : undefined}
              getCapture={async () => {
                if (isImage) {
                  setImageCors(true);
                  const started = Date.now();
                  while (Date.now() - started < 6000) {
                    const el = imageRef.current?.element();
                    if (el && el.crossOrigin === 'anonymous' && el.complete && el.naturalWidth > 0) return captureFromImage(el);
                    await new Promise((r) => setTimeout(r, 150));
                  }
                  setImageCors(false);
                  throw new CaptureError('tainted', 'This camera does not allow its picture to be recorded. Its server must send CORS headers (Access-Control-Allow-Origin). A gateway such as go2rtc can add them.');
                }
                if (!videoRef.current) throw new CaptureError('no_video', 'The feed has not started yet.');
                return captureFromVideo(videoRef.current);
              }}
            />
          )}
          <button
            type="button"
            onClick={onToggleConnect}
            aria-label={active ? 'Disconnect camera' : 'Connect camera'}
            className={`flex h-7 w-7 items-center justify-center rounded ${
              active
                ? 'bg-red-500/20 text-red-300 hover:bg-red-500/30'
                : 'bg-elevated text-label hover:bg-accent'
            }`}
          >
            {active ? <Square className="h-3 w-3 fill-current" /> : <Power className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onFullscreenPlayer}
            title="Open in full VLC player"
            className="flex h-7 w-7 items-center justify-center rounded text-label-2 hover:bg-white/5 hover:text-white"
          >
            <Play className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onEdit}
            aria-label={`Edit ${camera.name}`}
            className="flex h-7 w-7 items-center justify-center rounded text-label-2 hover:bg-white/5 hover:text-white"
          >
            <Edit3 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label={`Delete ${camera.name}`}
            className="flex h-7 w-7 items-center justify-center rounded text-label-2 hover:bg-red-500/15 hover:text-red-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};

export const CamerasView: React.FC = () => {
  const {
    cameras,
    settings,
    saveCamera,
    deleteCamera,
    reorderCameras,
    toggleFavorite,
    playMedia,
    setSection,
  } = useApp();

  const [layout, setLayout] = useState<GridLayout>(settings.cameraDefaultLayout || 4);
  const [activeCameraIds, setActiveCameraIds] = useState<Set<string>>(new Set());
  const [focusedCameraId, setFocusedCameraId] = useState<string | null>(null);
  const openEditor = (cam?: CameraSource) => {
    setCameraDraft(cam ? { id: cam.id, address: cam.address } : null);
    setSection('camera-setup');
  };

  const toggleConnect = (id: string) => {
    setActiveCameraIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const disconnectAll = () => setActiveCameraIds(new Set());

  const connectVisible = () => {
    const slice = displayedCameras.slice(0, Math.min(layout, 9));
    setActiveCameraIds(new Set(slice.map((c) => c.id)));
  };

  const moveCamera = (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= cameras.length) return;
    const ids = cameras.map((c) => c.id);
    const [moved] = ids.splice(idx, 1);
    ids.splice(targetIdx, 0, moved);
    void reorderCameras(ids);
  };

  const displayedCameras = focusedCameraId
    ? cameras.filter((c) => c.id === focusedCameraId)
    : cameras.slice(0, layout);

  const gridClass =
    focusedCameraId || layout === 1
      ? 'grid-cols-1'
      : layout === 2
      ? 'grid-cols-1 md:grid-cols-2'
      : layout === 4
      ? 'grid-cols-1 sm:grid-cols-2'
      : layout === 9
      ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
      : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4';

  return (
    <div className="space-y-5 p-4 lg:p-6">
      {/* Header & Layout Controls */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-label">Cameras</h1>
          <p className="mt-0.5 text-xs text-label-2 tabular-nums">
            {cameras.length} configured · {activeCameraIds.size} active stream
            {activeCameraIds.size === 1 ? '' : 's'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Grid Layout Selector */}
          <div className="flex items-center rounded-lg border border-white/10 bg-surface p-0.5">
            {([1, 2, 4, 9, 16] as GridLayout[]).map((count) => (
              <button
                key={count}
                type="button"
                onClick={() => {
                  setFocusedCameraId(null);
                  setLayout(count);
                }}
                className={`rounded-md px-2.5 py-1.5 font-[var(--font-mono)] text-xs font-medium tabular-nums transition-colors ${
                  !focusedCameraId && layout === count
                    ? 'bg-accent text-white'
                    : 'text-label-2 hover:text-white'
                } ${count === 16 ? 'hidden md:inline-block' : ''}`}
              >
                {count}x
              </button>
            ))}
          </div>

          {focusedCameraId && (
            <button
              type="button"
              onClick={() => setFocusedCameraId(null)}
              className="rounded-lg border border-white/10 bg-elevated px-3 py-2 text-xs font-medium text-label hover:bg-hover"
            >
              Exit Focus
            </button>
          )}

          {cameras.length > 0 && (
            <>
              <button
                type="button"
                onClick={activeCameraIds.size > 0 ? disconnectAll : connectVisible}
                className="rounded-lg border border-white/10 bg-surface px-3 py-2 text-xs font-medium text-label hover:bg-elevated"
              >
                {activeCameraIds.size > 0 ? 'Disconnect All' : 'Connect Visible'}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => openEditor()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-medium text-white hover:bg-accent-pressed"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Camera</span>
          </button>
        </div>
      </div>

      {/* Resource & Protocol Notice */}
      <div className="flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-surface px-4 py-3 text-xs text-label-2">
        <Shield className="mt-0.5 h-4 w-4 shrink-0 text-accent-text" />
        <span>
          Camera streams connect on demand to protect device CPU and bandwidth. HLS, WebRTC (WHEP), MJPEG, snapshot and MPEG-TS cameras play directly in the browser. RTSP feeds need a gateway such as go2rtc or MediaMTX to convert them first.
        </span>
      </div>

      {cameras.length === 0 ? (
        <div className="rounded-xl border border-white/[0.07] bg-surface p-12 text-center">
          <Camera className="mx-auto h-8 w-8 text-label-3" />
          <p className="mt-3 text-sm font-medium text-label">No cameras configured</p>
          <p className="mt-1 text-xs text-label-2">
            Add a phone camera app, an IP camera, or a feed from a gateway. Paste the address and TVmate picks the connection.
          </p>
        </div>
      ) : (
        <div className={`grid gap-4 ${gridClass}`}>
          {displayedCameras.map((cam, idx) => (
            <CameraTile
              key={cam.id}
              camera={cam}
              active={activeCameraIds.has(cam.id)}
              canMoveLeft={!focusedCameraId && idx > 0}
              canMoveRight={!focusedCameraId && idx < displayedCameras.length - 1}
              onToggleConnect={() => toggleConnect(cam.id)}
              onEnlarge={() => setFocusedCameraId(focusedCameraId === cam.id ? null : cam.id)}
              onFullscreenPlayer={() =>
                playMedia({
                  id: cam.id,
                  kind: 'camera',
                  sourceId: cam.id,
                  title: cam.name,
                  subtitle: cam.description || cam.connectionType.toUpperCase(),
                  streamUrl: cam.address,
                  formatHint:
                    cam.connectionType === 'rtsp_gateway' ? 'rtsp' : cam.connectionType,
                  gatewayUrl: cam.gatewayUrl,
                  isLive: true,
                })
              }
              onEdit={() => openEditor(cam)}
              onDelete={() => void deleteCamera(cam.id)}
              onToggleFavorite={() => {
                void saveCamera({ ...cam, favorite: !cam.favorite });
                void toggleFavorite({
                  itemId: cam.id,
                  kind: 'camera',
                  sourceId: cam.id,
                  title: cam.name,
                  subtitle: cam.connectionType.toUpperCase(),
                  image: cam.previewImage,
                });
              }}
              onMove={(dir) => moveCamera(idx, dir)}
            />
          ))}
        </div>
      )}

    </div>
  );
};
