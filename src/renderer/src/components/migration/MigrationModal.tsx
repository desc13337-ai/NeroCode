import React, { useState } from "react";
import { ArrowRight, Database } from "../icons/lucide";
import type { Conversation } from "../../domain/types";
import "./MigrationModal.css";

interface MigrationModalProps {
  conversations: Record<string, Conversation>;
  onComplete: () => void;
  onPurgeGhost?: (id: string) => void;
}

export const MIGRATION_KEY_V034 = "crabcode.migration.v0.3.4";

export const MigrationModal: React.FC<MigrationModalProps> = ({
  conversations,
  onComplete,
  onPurgeGhost,
}) => {
  const [status, setStatus] = useState<"idle" | "migrating" | "done">("idle");
  const [progressIndex, setProgressIndex] = useState(0);

  const convList = Object.values(conversations);
  const total = convList.length;

  const handleStart = async (): Promise<void> => {
    setStatus("migrating");
    setProgressIndex(0);

    for (let i = 0; i < total; i++) {
      const conv = convList[i];
      if (conv && window.api?.chats) {
        if (conv.messages && conv.messages.length > 0) {
          try {
            await window.api.chats.save(conv.id, conv.messages);
          } catch (e) {
            console.error(`[migration] Failed to migrate chat ${conv.id}:`, e);
          }
        } else {
          
          try {
            const diskMsgs = await window.api.chats.load(conv.id);
            if (!Array.isArray(diskMsgs) || diskMsgs.length === 0) {
              console.log(`[migration] purging ghost conversation ${conv.id}`);
              onPurgeGhost?.(conv.id);
            }
          } catch {
            
          }
        }
      }
      setProgressIndex(i + 1);
      
      await new Promise((r) => setTimeout(r, 20));
    }

    localStorage.setItem(MIGRATION_KEY_V034, "true");
    setStatus("done");
    setTimeout(() => {
      onComplete();
    }, 400);
  };

  const percent = total > 0 ? Math.round((progressIndex / total) * 100) : 100;

  return (
    <div className="migration-backdrop">
      <div className="migration-modal">
        <div className="migration-modal__header">
          <div className="migration-modal__icon-wrap">
            <Database className="migration-modal__icon" strokeWidth={2} />
          </div>
          <div>
            <h2 className="migration-modal__title">Обновление хранилища v0.3.4</h2>
            <div className="migration-modal__subtitle">Оптимизация памяти и переноса истории чатов на диск</div>
          </div>
        </div>

        <p className="migration-modal__description">
          В версии 0.3.4 полная история чатов переносится из <code className="migration-modal__code">localStorage</code> в дисковые файлы. Это ускоряет работу приложения и защищает от ошибок нехватки памяти (OOM).
        </p>

        {status === "idle" && (
          <button onClick={handleStart} className="migration-modal__btn">
            <span>Приступить к обновлению</span>
            <ArrowRight size={16} strokeWidth={2} />
          </button>
        )}

        {status !== "idle" && (
          <div className="migration-modal__progress-wrap">
            <div className="migration-modal__progress-info">
              <span>{status === "done" ? "Миграция завершена!" : `Перенос чатов: ${progressIndex} из ${total}`}</span>
              <span className="migration-modal__percent">{percent}%</span>
            </div>

            <div className="migration-modal__track">
              <div
                className="migration-modal__fill"
                style={{ width: `${percent}%` }}
              />
            </div>

            {status === "done" && (
              <div className="migration-modal__success">
                Все диалоги успешно сохранены на диск!
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
