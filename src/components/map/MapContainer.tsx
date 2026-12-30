"use client";

import React, { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Navigation, AlertCircle, Loader2, Menu, X, Heart, Trash2, MapPinPlus, User as UserIcon, Settings, Calendar } from "lucide-react";

const schedulePath = "/schedule";

interface MapContainerProps {
  mapContainerRef: React.RefObject<HTMLDivElement | null>;
  loading: boolean;
  mapError: string | null;
  locateUser: () => void;
  canOpenSchedule: boolean;
  onOpenSpotList?: () => void;
  onOpenAddressSearch?: () => void;
  onOpenTrash?: () => void;
  onOpenProfileEdit?: () => void;
  onOpenSettings?: () => void;
  profileAvatarUrl?: string | null;
  pushEnabled?: boolean;
  onSendInstantPush?: () => void;
  pushLoading?: boolean;
  onOpenCustomPushModal?: () => void;
}

export const MapContainer: React.FC<MapContainerProps> = ({
  mapContainerRef,
  loading,
  mapError,
  locateUser,
  canOpenSchedule,
  onOpenSpotList,
  onOpenAddressSearch,
  onOpenTrash,
  onOpenProfileEdit,
  onOpenSettings,
  profileAvatarUrl = null,
  pushEnabled = false,
  onSendInstantPush,
  pushLoading = false,
  onOpenCustomPushModal,
}) => {
  const router = useRouter();
  const [isPopcatOpen, setIsPopcatOpen] = useState<boolean>(false);
  const [isCooldown, setIsCooldown] = useState<boolean>(false);
  const [isMenuOpen, setIsMenuOpen] = useState<boolean>(false);

  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const clickTimerRef = useRef<NodeJS.Timeout | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (canOpenSchedule && !loading) router.prefetch(schedulePath);
  }, [canOpenSchedule, loading, router]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
    };
  }, []);

  // Close map menu when touching/clicking outside
  useEffect(() => {
    if (!isMenuOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
    };
  }, [isMenuOpen]);

  const handleSendPush = async () => {
    if (isCooldown || pushLoading) return;

    setIsCooldown(true);
    setIsPopcatOpen(true);

    if (onSendInstantPush) {
      try {
        await onSendInstantPush();
      } catch (err) {
        console.error("[MapContainer] Error sending push:", err);
      }
    }

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setIsPopcatOpen(false);
      setIsCooldown(false);
    }, 1000);
  };

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();

    if (clickTimerRef.current) {
      clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
      onOpenCustomPushModal?.();
    } else {
      clickTimerRef.current = setTimeout(() => {
        clickTimerRef.current = null;
        handleSendPush();
      }, 250);
    }
  };

  return (
    <>
      {/* Loading & Error Screen */}
      {(loading || mapError) && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-bg/95 backdrop-blur-sm px-6 text-center transition-opacity duration-500">
          {mapError ? (
            <div className="max-w-md p-6 bg-warn-tint border border-warn/25 rounded-2xl shadow-[var(--shadow-card)] flex flex-col items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-warn/15 flex items-center justify-center text-warn">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="font-semibold text-ink text-base">카카오 지도 로드 실패</h3>
                <p className="text-xs text-ink-muted leading-relaxed font-medium">{mapError}</p>
              </div>
              <div className="w-full mt-2 pt-4 border-t border-warn/25 text-left space-y-2">
                <p className="text-[11px] text-ink-muted font-semibold">🔧 해결 방법:</p>
                <ol className="text-[10px] text-ink-muted list-decimal list-inside space-y-1 leading-relaxed">
                  <li>
                    <a
                      href="https://developers.kakao.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-memory hover:underline font-semibold"
                    >
                      카카오 개발자 센터
                    </a>
                    에 로그인합니다.
                  </li>
                  <li>
                    등록된 애플리케이션의 <span className="font-semibold text-ink">플랫폼 &gt; Web</span> 설정으로 이동합니다.
                  </li>
                  <li>
                    사이트 도메인에 현재 접속 주소(
                    <span className="font-semibold text-ink font-mono">http://localhost:3000</span>)가 등록되어 있는지 확인합니다.
                  </li>
                </ol>
              </div>
            </div>
          ) : (
            <>
              <div className="relative flex items-center justify-center mb-4">
                <div className="absolute w-16 h-16 rounded-full bg-memory/10 animate-pulse" />
                <Loader2 className="w-8 h-8 text-memory animate-spin" />
              </div>
              <p className="text-sm font-medium text-ink-muted animate-pulse">지도를 불러오고 있습니다...</p>
            </>
          )}
        </div>
      )}

      {/* Map DOM Element */}
      <div
        ref={mapContainerRef}
        id="map"
        className="w-full h-full z-0 transition-opacity duration-300"
        style={{ opacity: loading ? 0 : 1 }}
      />

      {/* Map Floating Control Area (Bottom Right) */}
      {!loading && (
        <div className="absolute bottom-10 right-6 z-10 flex flex-col items-center gap-3">
          {/* Floating Push Send Button (Popcat Animation & Double Click to Open Settings) */}
          {pushEnabled && (
            <button
              type="button"
              onClick={handleClick}
              disabled={isCooldown || pushLoading}
              title="상대방에게 알림 보내기 💌 (더블클릭 하면 설정창 열림)"
              aria-label="상대방에게 알림 전송 (더블클릭 하면 설정창 열림)"
              className="bg-transparent border-none p-0 outline-none transition-transform cursor-pointer flex items-center justify-center drop-shadow-md active:scale-90"
            >
              <img
                src={isPopcatOpen ? "/icons/popcat_open.png" : "/icons/popcat_close.png"}
                alt={isPopcatOpen ? "Popcat Open" : "Popcat Close"}
                className="w-12 h-12 object-contain select-none pointer-events-none"
              />
            </button>
          )}

          {/* Map Menu Button & Popover */}
          <div ref={menuRef} className="relative">
            {/* Menu Popover */}
            {isMenuOpen && (
              <div className="absolute bottom-14 right-0 w-max bg-surface border border-line rounded-2xl shadow-[var(--shadow-sheet)] overflow-hidden py-1.5">
                {onOpenProfileEdit && (
                  <button
                    onClick={() => {
                      onOpenProfileEdit();
                      setIsMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-ink-muted hover:bg-memory-tint hover:text-memory active:bg-memory-line transition-colors cursor-pointer"
                  >
                    {profileAvatarUrl ? (
                      <img
                        src={profileAvatarUrl}
                        alt="내 프로필"
                        className="w-5 h-5 -mx-0.5 rounded-full object-cover border border-line select-none pointer-events-none"
                      />
                    ) : (
                      <UserIcon className="w-4 h-4" />
                    )}
                    프로필 수정
                  </button>
                )}
                <button
                  onClick={() => {
                    onOpenSpotList?.();
                    setIsMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-ink-muted hover:bg-memory-tint hover:text-memory active:bg-memory-line transition-colors cursor-pointer"
                >
                  <Heart className="w-4 h-4 fill-current" />
                  추억 모아보기
                </button>
                {canOpenSchedule && (
                  <Link
                    href={schedulePath}
                    prefetch
                    onNavigate={() => setIsMenuOpen(false)}
                    className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-ink-muted hover:bg-memory-tint hover:text-memory active:bg-memory-line transition-colors"
                  >
                    <Calendar className="w-4 h-4" aria-hidden />
                    일정
                  </Link>
                )}
                <button
                  onClick={() => {
                    onOpenAddressSearch?.();
                    setIsMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-ink-muted hover:bg-memory-tint hover:text-memory active:bg-memory-line transition-colors cursor-pointer"
                >
                  <MapPinPlus className="w-4 h-4" />
                  주소로 추가
                </button>
                <button
                  onClick={() => {
                    onOpenTrash?.();
                    setIsMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-ink-muted hover:bg-memory-tint hover:text-memory active:bg-memory-line transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  휴지통
                </button>
                <button
                  onClick={() => {
                    locateUser();
                    setIsMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-ink-muted hover:bg-memory-tint hover:text-memory active:bg-memory-line transition-colors cursor-pointer"
                >
                  <Navigation className="w-4 h-4 fill-current" />
                  현재 위치로
                </button>
                <button
                  onClick={() => {
                    onOpenSettings?.();
                    setIsMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-ink-muted hover:bg-memory-tint hover:text-memory active:bg-memory-line transition-colors cursor-pointer"
                >
                  <Settings className="w-4 h-4" />
                  설정
                </button>
              </div>
            )}

            {/* Menu Toggle Button */}
            <button
              onClick={() => setIsMenuOpen((prev) => !prev)}
              className="w-12 h-12 rounded-full bg-surface border border-line text-ink-muted flex items-center justify-center shadow-[var(--shadow-card)] hover:text-memory hover:border-memory-line active:scale-95 transition-all duration-200 cursor-pointer"
              aria-label="지도 메뉴"
              aria-expanded={isMenuOpen}
            >
              {isMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
