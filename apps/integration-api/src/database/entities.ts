import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';
import { AckCode, ErrorClass, MessageSource, MessageStatus, UserRole } from '@hl7-fhir/shared-types';

@Entity({ name: 'users' })
export class UserEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ unique: true })
  email!: string;

  @Column({ name: 'password_hash' })
  passwordHash!: string;

  @Column({ type: 'varchar' })
  role!: UserRole;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity({ name: 'messages' })
@Index(['sendingFacility', 'messageControlId'], { unique: true })
@Index(['status', 'receivedAt'])
export class MessageEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'correlation_id', type: 'uuid' })
  correlationId!: string;

  @Column({ name: 'message_control_id' })
  messageControlId!: string;

  @Column({ name: 'sending_application', default: '' })
  sendingApplication!: string;

  @Column({ name: 'sending_facility' })
  sendingFacility!: string;

  @Column({ name: 'receiving_application', default: '' })
  receivingApplication!: string;

  @Column({ name: 'receiving_facility', default: '' })
  receivingFacility!: string;

  @Column({ name: 'message_type' })
  messageType!: string;

  @Column({ name: 'trigger_event', default: '' })
  triggerEvent!: string;

  @Column({ name: 'patient_identifier', type: 'varchar', nullable: true })
  patientIdentifier!: string | null;

  @Column({ type: 'varchar' })
  source!: MessageSource;

  @Column({ type: 'varchar' })
  status!: MessageStatus;

  @Column({ name: 'raw_message', type: 'text' })
  rawMessage!: string;

  @Column({ type: 'jsonb', nullable: true })
  parsed!: unknown;

  @Column({ type: 'jsonb', nullable: true })
  validation!: unknown;

  @Column({ name: 'ack_code', type: 'varchar', nullable: true })
  ackCode!: AckCode | null;

  @Column({ name: 'ack_message', type: 'text', nullable: true })
  ackMessage!: string | null;

  @Column({ name: 'fhir_bundle', type: 'jsonb', nullable: true })
  fhirBundle!: unknown;

  @Column({ name: 'hapi_response', type: 'jsonb', nullable: true })
  hapiResponse!: unknown;

  @Column({ name: 'error_class', type: 'varchar', nullable: true })
  errorClass!: ErrorClass | null;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage!: string | null;

  @Column({ name: 'retry_count', type: 'int', default: 0 })
  retryCount!: number;

  @Column({ name: 'processing_time_ms', type: 'int', nullable: true })
  processingTimeMs!: number | null;

  @Column({ name: 'received_at', type: 'timestamptz' })
  receivedAt!: Date;

  @Column({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt!: Date | null;
}

@Entity({ name: 'message_events' })
export class MessageEventEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'message_id', type: 'uuid' })
  messageId!: string;

  @Column()
  status!: string;

  @Column({ type: 'text', nullable: true })
  detail!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity({ name: 'dead_letters' })
export class DeadLetterEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'message_id', type: 'uuid' })
  messageId!: string;

  @Column({ type: 'text' })
  reason!: string;

  @Column({ name: 'error_class', type: 'varchar' })
  errorClass!: ErrorClass;

  @Column({ name: 'retry_count', type: 'int' })
  retryCount!: number;

  @Column({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @Column({ name: 'resolved_at', type: 'timestamptz', nullable: true })
  resolvedAt!: Date | null;
}

@Entity({ name: 'audit_logs' })
export class AuditEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column()
  actor!: string;

  @Column()
  action!: string;

  @Column({ name: 'resource_type' })
  resourceType!: string;

  @Column({ name: 'resource_id', type: 'varchar', nullable: true })
  resourceId!: string | null;

  @Column({ name: 'correlation_id', type: 'uuid', nullable: true })
  correlationId!: string | null;

  @Column({ type: 'jsonb', nullable: true })
  metadata!: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity({ name: 'fhir_subscriptions' })
export class SubscriptionEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column()
  criteria!: string;

  @Column()
  endpoint!: string;

  @Column({ type: 'varchar' })
  status!: string;

  @Column({ name: 'hapi_subscription_id', type: 'varchar', nullable: true })
  hapiSubscriptionId!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity({ name: 'subscription_notifications' })
@Index(['eventId'], { unique: true })
export class NotificationEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'subscription_id', type: 'uuid', nullable: true })
  subscriptionId!: string | null;

  @Column({ name: 'event_id' })
  eventId!: string;

  @Column({ type: 'jsonb', nullable: true })
  payload!: unknown;

  @Column({ type: 'varchar' })
  status!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity({ name: 'epic_activity' })
export class EpicActivityEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'resource_type' })
  resourceType!: string;

  @Column({ name: 'epic_id', type: 'varchar', nullable: true })
  epicId!: string | null;

  @Column({ type: 'varchar' })
  status!: string;

  @Column({ type: 'text', nullable: true })
  detail!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
