import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { eq, sql } from 'drizzle-orm';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type AppDb } from './client.js';
import {
  account,
  billingAccounts,
  itemEvents,
  items,
  projects,
  rateLimit,
  session,
  statuses,
  user,
  verification,
} from './schema.js';

const migrationsDir = resolve(process.cwd(), 'netlify/database/migrations');

function findForeignKey(table: PgTable, columnName: string) {
  return getTableConfig(table).foreignKeys.find(
    (fk) => fk.reference().columns[0]?.name === columnName,
  );
}

describe('database schema', () => {
  it('defines auth, billing, and core tables, foreign keys, unique constraints, and indexes', () => {
    expect(getTableConfig(user).name).toBe('user');
    expect(getTableConfig(rateLimit).name).toBe('rate_limit');
    expect(getTableConfig(projects).name).toBe('projects');
    expect(getTableConfig(statuses).name).toBe('statuses');
    expect(getTableConfig(items).name).toBe('items');
    expect(getTableConfig(itemEvents).name).toBe('item_events');

    const sessionConfig = getTableConfig(session);
    expect(sessionConfig.indexes).toHaveLength(1);
    expect(findForeignKey(session, 'user_id')?.onDelete).toBe('cascade');
    expect(findForeignKey(session, 'user_id')?.reference().foreignTable).toBe(user);

    const accountConfig = getTableConfig(account);
    expect(accountConfig.indexes).toHaveLength(1);
    expect(findForeignKey(account, 'user_id')?.onDelete).toBe('cascade');
    expect(findForeignKey(account, 'user_id')?.reference().foreignTable).toBe(user);

    const verificationConfig = getTableConfig(verification);
    expect(verificationConfig.indexes).toHaveLength(1);

    const billingConfig = getTableConfig(billingAccounts);
    expect(billingConfig.foreignKeys).toHaveLength(1);
    expect(findForeignKey(billingAccounts, 'user_id')?.onDelete).toBe('cascade');
    expect(findForeignKey(billingAccounts, 'user_id')?.reference().foreignTable).toBe(user);

    const projectsConfig = getTableConfig(projects);
    const projectsUserFk = findForeignKey(projects, 'user_id');
    expect(projectsUserFk?.onDelete).toBe('cascade');
    expect(projectsUserFk?.reference().foreignTable).toBe(user);
    expect(projectsConfig.uniqueConstraints.map((u) => u.name)).toContain(
      'projects_user_key_unique',
    );

    const statusesConfig = getTableConfig(statuses);
    const statusesUserFk = findForeignKey(statuses, 'user_id');
    const statusesProjectFk = findForeignKey(statuses, 'project_id');
    expect(statusesUserFk?.onDelete).toBe('cascade');
    expect(statusesUserFk?.reference().foreignTable).toBe(user);
    expect(statusesProjectFk?.onDelete).toBe('cascade');
    expect(statusesProjectFk?.reference().foreignTable).toBe(projects);
    const statusesUnique = statusesConfig.uniqueConstraints.find(
      (u) => u.name === 'statuses_user_project_key_unique',
    );
    expect(statusesUnique?.nullsNotDistinct).toBe(true);
    const statusesIndexNames = statusesConfig.indexes.map((idx) => idx.config.name);
    expect(statusesIndexNames).toContain('statuses_project_idx');
    expect(statusesIndexNames).not.toContain('statuses_user_project_idx');

    const itemsConfig = getTableConfig(items);
    const itemsProjectFk = findForeignKey(items, 'project_id');
    const itemsStatusFk = findForeignKey(items, 'status_id');
    expect(itemsProjectFk?.onDelete).toBe('cascade');
    expect(itemsProjectFk?.reference().foreignTable).toBe(projects);
    expect(itemsStatusFk).toBeDefined();
    expect(itemsStatusFk?.reference().foreignTable).toBe(statuses);
    expect(itemsStatusFk?.onDelete).toBe('no action');
    expect(itemsConfig.uniqueConstraints.map((u) => u.name)).toContain(
      'items_project_number_unique',
    );
    expect(itemsConfig.indexes.map((idx) => idx.config.name)).toContain('items_status_idx');

    const itemEventsConfig = getTableConfig(itemEvents);
    const itemEventsUserFk = findForeignKey(itemEvents, 'user_id');
    expect(itemEventsUserFk?.onDelete).toBe('cascade');
    expect(itemEventsUserFk?.reference().foreignTable).toBe(user);
    expect(findForeignKey(itemEvents, 'project_id')).toBeUndefined();
    expect(findForeignKey(itemEvents, 'item_id')).toBeUndefined();
    expect(itemEventsConfig.foreignKeys).toHaveLength(1);
    const itemEventsIndexNames = itemEventsConfig.indexes.map((idx) => idx.config.name);
    expect(itemEventsIndexNames).toContain('item_events_user_created_idx');
    expect(itemEventsIndexNames).toContain('item_events_item_created_idx');
  });
});

describe('database schema migrations', () => {
  let netlifyDb: NetlifyDB;
  let db: AppDb;

  beforeAll(async () => {
    netlifyDb = new NetlifyDB({ logger: () => undefined });
    const connectionString = await netlifyDb.start();
    await netlifyDb.applyMigrations(migrationsDir);
    db = createDb(connectionString);
  });

  afterAll(async () => {
    await db.$client.end();
    await netlifyDb.stop();
  });

  it('creates the statuses.project_id foreign key constraint', async () => {
    const result = await db.execute<{ constraint_name: string }>(sql`
      SELECT tc.constraint_name
      FROM information_schema.table_constraints AS tc
      JOIN information_schema.key_column_usage AS kcu
        ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
      WHERE tc.table_schema = 'public'
        AND tc.table_name = 'statuses'
        AND tc.constraint_type = 'FOREIGN KEY'
        AND kcu.column_name = 'project_id'
    `);

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.constraint_name).toBe('statuses_project_id_projects_id_fkey');
  });

  it('cascades deletes cleanly for projects and users', async () => {
    const userId = 'user-cascade-test';
    await db.insert(user).values({
      id: userId,
      name: 'Cascade Tester',
      email: 'cascade@example.com',
    });

    const [templateStatus] = await db
      .insert(statuses)
      .values({
        userId,
        projectId: null,
        key: 'todo',
        name: 'Todo',
        category: 'unstarted',
        position: 0,
      })
      .returning();
    expect(templateStatus).toBeDefined();

    const [project] = await db
      .insert(projects)
      .values({ userId, key: 'PROJA', name: 'Project A' })
      .returning();
    expect(project).toBeDefined();

    const [projectStatus] = await db
      .insert(statuses)
      .values({
        userId,
        projectId: project!.id,
        key: 'doing',
        name: 'Doing',
        category: 'started',
        position: 1,
      })
      .returning();
    expect(projectStatus).toBeDefined();

    await db.insert(items).values([
      {
        projectId: project!.id,
        number: 1,
        title: 'Item on template status',
        statusId: templateStatus!.id,
        rank: 'a0',
      },
      {
        projectId: project!.id,
        number: 2,
        title: 'Item on project status',
        statusId: projectStatus!.id,
        rank: 'a1',
      },
    ]);

    await db.insert(itemEvents).values({
      userId,
      projectId: project!.id,
      type: 'project.created',
      payload: { key: 'PROJA' },
    });

    await db.delete(projects).where(eq(projects.id, project!.id));

    expect(await db.select().from(items).where(eq(items.projectId, project!.id))).toHaveLength(0);
    expect(
      await db.select().from(statuses).where(eq(statuses.projectId, project!.id)),
    ).toHaveLength(0);
    expect(
      await db.select().from(statuses).where(eq(statuses.id, templateStatus!.id)),
    ).toHaveLength(1);
    expect(await db.select().from(itemEvents).where(eq(itemEvents.userId, userId))).toHaveLength(1);

    await db.delete(user).where(eq(user.id, userId));

    expect(await db.select().from(projects).where(eq(projects.userId, userId))).toHaveLength(0);
    expect(await db.select().from(statuses).where(eq(statuses.userId, userId))).toHaveLength(0);
    expect(await db.select().from(items).where(eq(items.projectId, project!.id))).toHaveLength(0);
    expect(await db.select().from(itemEvents).where(eq(itemEvents.userId, userId))).toHaveLength(0);
  });
});
