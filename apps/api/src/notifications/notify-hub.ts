import { Global, Injectable, Logger, Module } from '@nestjs/common';

/**
 * v0.1.276 (ADR-S40) — Aviso en proceso de "pasó algo que alguien puede
 * querer saber" (un comentario, una mención en la descripción). Igual que
 * `RecordChangeHub`: existe para no acoplar comentarios y registros al
 * módulo de avisos (y no armar ciclos de dependencias). Los cambios de
 * CAMPOS llegan por `RecordChangeHub`.
 */
export type NotifyEvent =
    | {
          type: 'comment';
          tenantId: number;
          listId: number;
          recordId: number;
          actorId: number;
          body: string;
          /** Ya mencionados en ESE comentario (reciben `mention`, no `comment`). */
          mentioned: number[];
          /**
           * C1 — equipos mencionados con `@manija` (sus personas reciben la
           * mención si pueden ver el registro; nunca quien escribió).
           */
          mentionedTeams?: Array<{ teamId: number; name: string; userIds: number[] }>;
          commentId?: number;
          /** `client` = el cliente del portal también lo ve; `guest` = el invitado de afuera. */
          visibility?: 'internal' | 'client' | 'guest';
          /**
           * Lo escribió el CLIENTE desde su portal (no un miembro del equipo):
           * el aviso dice «El cliente comentó…» y a él no se lo pone a seguir.
           */
          fromClient?: boolean;
          /** Nombre del cliente que comentó (si `fromClient`). */
          clientName?: string;
          /**
           * v0.1.444 — por dónde llegó: la app, el portal del cliente o un
           * correo a la mesa de ayuda (el disparador «Cuando se agrega un
           * comentario» lo usa en `{{comentario.origen}}`).
           */
          source?: 'app' | 'portal' | 'email';
          /** v0.1.444 — lo dejó un agente de IA: no dispara automatizaciones (evita bucles). */
          fromAgent?: boolean;
          /**
           * v0.1.466 — lo dejó la acción «Agregar un comentario» de una
           * automatización (`actorId` = 0): no dispara automatizaciones (evita
           * bucles) y el aviso nombra a la automatización.
           */
          fromAutomation?: { id: number; name: string };
          /**
           * v0.1.291 — es una RESPUESTA en el hilo de este comentario raíz:
           * quienes escribieron en el hilo reciben «respondió».
           */
          parentId?: number;
      }
    | {
          /**
           * ADR-S128 — al EDITAR un comentario se nombró a alguien más: les
           * llega la mención sólo a los que se sumaron. No es un comentario
           * nuevo (ni para quien sigue el registro ni para lo automático).
           */
          type: 'comment_mention';
          tenantId: number;
          listId: number;
          recordId: number;
          actorId: number;
          body: string;
          commentId: number;
          mentioned: number[];
          mentionedTeams: Array<{ teamId: number; name: string; userIds: number[] }>;
      }
    | {
          /**
           * El CLIENTE creó un registro desde su portal (abrió un ticket): se
           * avisa a quienes siguen SU registro (el del portal).
           */
          type: 'portal_record_created';
          tenantId: number;
          /** El registro nuevo. */
          listId: number;
          recordId: number;
          actorId: number;
          clientName: string;
          /** El registro del cliente (el de su portal). */
          parentRecordId: number;
          title: string;
          listName: string;
      }
    | {
          /** v0.1.508 (I11) — una hoja de horas enviada (a quienes aprueban) o decidida (a su dueño). */
          type: 'timesheet';
          tenantId: number;
          actorId: number;
          userIds: number[];
          title: string;
          body: string;
      }
    | {
          /** v0.1.507 (C11) — le asignaron un comentario a alguien. */
          type: 'comment_assigned';
          tenantId: number;
          listId: number;
          recordId: number;
          actorId: number;
          assigneeId: number;
          body: string;
      }
    | {
          /**
           * A9 — le asignaron ítems de un checklist (a una o varias personas):
           * reciben `assigned` con el texto del ítem.
           */
          type: 'checklist_assigned';
          tenantId: number;
          listId: number;
          recordId: number;
          actorId: number;
          assignments: Array<{ userId: number; text: string; checklist: string }>;
      }
    | {
          /**
           * D5 — pasó algo con una cita de la agenda (se agendó, se reprogramó o
           * se canceló desde la página o el enlace del cliente): a quien atiende
           * le llega con el texto de la agenda («Nueva cita: …»). `kind`
           * decide la preferencia de correo (agendar = `assigned`).
           */
          type: 'booking';
          tenantId: number;
          listId: number;
          recordId: number;
          userIds: number[];
          kind: 'assigned' | 'update';
          title: string;
          body: string;
      }
    | {
          /**
           * v0.1.367 — una suscripción del registro falló un cobro, entró en
           * mora, venció o se canceló: a quien la creó y a quienes siguen el
           * registro (con el ACL de siempre), kind `subscription`.
           */
          type: 'subscription';
          tenantId: number;
          listId: number;
          recordId: number;
          userIds: number[];
          title: string;
          body: string;
      }
    | {
          /**
           * v0.1.412 (ADR-S103) — llegó un pedido de la tienda: a las personas
           * elegidas en la tienda (o a quien la creó), kind `shop`.
           */
          type: 'shop';
          tenantId: number;
          listId: number;
          recordId: number;
          userIds: number[];
          title: string;
          body: string;
      }
    | {
          /**
           * D6 (v0.1.446) — alguien firmó o rechazó un documento que se mandó a
           * firmar, o firmaron todos: a quien lo pidió, kind `signature`.
           */
          type: 'signature';
          tenantId: number;
          listId: number;
          recordId: number;
          userIds: number[];
          title: string;
          body: string;
      }
    | {
          /** v0.1.525 — llegó una respuesta de un formulario: a quienes eligió el formulario, kind `form`. */
          type: 'form';
          tenantId: number;
          listId: number;
          recordId: number;
          userIds: number[];
          formName: string;
      }
    | {
          type: 'description_mention';
          tenantId: number;
          listId: number;
          recordId: number;
          actorId: number;
          /** Sólo los que se sumaron en este guardado. */
          userIds: number[];
          /** C1 — equipos mencionados que se sumaron en este guardado. */
          teamIds?: number[];
          snippet: string;
      };

type Listener = (event: NotifyEvent) => void | Promise<void>;

@Injectable()
export class NotifyHub {
    private readonly logger = new Logger(NotifyHub.name);
    private readonly listeners: Listener[] = [];

    subscribe(listener: Listener): void {
        this.listeners.push(listener);
    }

    /** Fire-and-forget: un aviso que falla nunca rompe la acción de la persona. */
    emit(event: NotifyEvent): void {
        for (const l of this.listeners) {
            try {
                void Promise.resolve(l(event)).catch((err) => this.logger.error(`Aviso (${event.type}): ${String(err)}`));
            } catch (err) {
                this.logger.error(`Aviso (${event.type}): ${String(err)}`);
            }
        }
    }
}

@Global()
@Module({ providers: [NotifyHub], exports: [NotifyHub] })
export class NotifyHubModule {}
