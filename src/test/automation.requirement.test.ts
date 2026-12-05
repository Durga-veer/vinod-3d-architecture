// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createUser, testDb } from './db';

let db: PGlite;
let admin: string;
let client: string;
beforeAll(async () => {
  db = await testDb();
  admin = await createUser(db, 'automation-owner@test.dev');
  client = await createUser(db, 'automation-client@test.dev');
  await db.query("insert into public.user_roles(user_id, role) values ($1, 'admin')", [admin]);
});
afterAll(async () => { await db?.close(); });

describe('AI usage accepts the existing four and six new automation features', () => {
  it.each(['lead_assist','quote_wording','diary_polish','site_assistant','inbound_reply','lead_score','progress_summary','daily_summary','voice_diary','social_post'])('The server can log the %s feature', async (feature) => {
    const result = await db.query('insert into public.ai_requests(feature) values ($1) returning feature', [feature]);
    expect(result.rows).toEqual([{ feature }]);
  });
  it('The server cannot log an unrecognized feature', async () => {
    await expect(db.query("insert into public.ai_requests(feature) values ('unrecognized')")).rejects.toThrow(/check constraint/);
  });
});

describe('Only admins can read automation records and only the server can create or delete them', () => {
  const tables = ['automation_settings','outbound_messages','conversations','inbound_messages','quote_links'];
  beforeAll(async () => {
    const convo = await db.query<{id:string}>("insert into public.conversations(contact) values ('919876543210') returning id");
    const conversation = convo.rows[0];
    if (!conversation) throw new Error('Conversation not created');
    await db.query("insert into public.inbound_messages(conversation_id,body) values ($1,'Hello')", [conversation.id]);
    await db.query("insert into public.outbound_messages(automation,conversation_id) values ('lead_welcome',$1)", [conversation.id]);
    const quote = await db.query<{id:string}>("insert into public.quotes(client_name,client_phone,project_type) values ('Alex','919876543210','Residential') returning id");
    const quotation = quote.rows[0];
    if (!quotation) throw new Error('Quote not created');
    await db.query('insert into public.quote_links(quote_id,token) values ($1,$2)', [quotation.id, 'a'.repeat(32)]);
  });
  it.each(tables)('An admin can read %s records', async (table) => {
    const result = await asUser(db, admin, tx => tx.query(`select id from public.${table}`));
    expect(result.rows.length).toBeGreaterThan(0);
  });
  it.each(tables)('A client cannot read %s records', async (table) => {
    expect((await asUser(db, client, tx => tx.query(`select id from public.${table}`))).rows).toEqual([]);
  });
  it.each(tables)('A visitor cannot read %s records', async (table) => {
    await expect(asUser(db, null, tx => tx.query(`select id from public.${table}`))).rejects.toThrow(/permission denied/);
  });
  it.each(tables)('An admin cannot insert %s records through client access', async (table) => {
    await expect(asUser(db, admin, tx => tx.query(`insert into public.${table} default values`))).rejects.toThrow(/permission denied/);
  });
  it.each(tables)('An admin cannot delete %s records through client access', async (table) => {
    await expect(asUser(db, admin, tx => tx.query(`delete from public.${table}`))).rejects.toThrow(/permission denied/);
  });
  it.each(tables)('The server has full access to %s records', async (table) => {
    const result = await db.query<{allowed:boolean}>("select has_table_privilege('service_role',$1,'SELECT,INSERT,UPDATE,DELETE') as allowed", [`public.${table}`]);
    expect(result.rows).toEqual([{allowed:true}]);
  });
});

describe('Admins can update automation settings and conversations but no other automation records', () => {
  it('An admin can disable automation settings', async () => {
    expect((await asUser(db, admin, tx => tx.query('update public.automation_settings set master_enabled=false returning master_enabled'))).rows).toEqual([{master_enabled:false}]);
  });
  it('A client cannot change automation settings', async () => {
    expect((await asUser(db, client, tx => tx.query('update public.automation_settings set master_enabled=true returning id'))).rows).toEqual([]);
  });
  it('An admin can pause a conversation', async () => {
    expect((await asUser(db, admin, tx => tx.query('update public.conversations set ai_paused=true returning ai_paused'))).rows).toEqual([{ai_paused:true}]);
  });
  it('A client cannot pause conversations', async () => {
    expect((await asUser(db, client, tx => tx.query('update public.conversations set ai_paused=true returning id'))).rows).toEqual([]);
  });
  it.each(['outbound_messages','inbound_messages','quote_links'])('An admin cannot update %s records through client access', async table => {
    await expect(asUser(db, admin, tx => tx.query(`update public.${table} set id=id`))).rejects.toThrow(/permission denied/);
  });
});

describe('Automation settings have one row and start disabled with quiet hours from 21:00 to 08:00', () => {
  it('The owner starts with disabled automation and the requested quiet hours', async () => {
    expect((await db.query('select id, master_enabled, automations, quiet_start, quiet_end from public.automation_settings')).rows).toEqual([{id:1,master_enabled:false,automations:{},quiet_start:'21:00:00',quiet_end:'08:00:00'}]);
  });
  it('The server cannot create a second settings identity', async () => {
    await expect(db.query('insert into public.automation_settings(id) values (2)')).rejects.toThrow(/check constraint/);
  });
});

describe('Leads use only the seven sources and scores from 0 to 100', () => {
  it.each(['form','estimator','assistant','whatsapp','instagram','facebook','manual'])('The server can store a lead from %s', async source => {
    const result = await db.query("insert into public.enquiry_leads(name,phone,project_type,source) values ('Alex',$1,'Residential',$2) returning source", [crypto.randomUUID().slice(0,20), source]);
    expect(result.rows).toEqual([{source}]);
  });
  it('The server cannot store an unknown lead source', async () => {
    await expect(db.query("insert into public.enquiry_leads(name,phone,project_type,source) values ('Alex','919111111111','Residential','other')")).rejects.toThrow(/check constraint/);
  });
  it.each([-1,101])('The server cannot store lead score %s', async score => {
    await expect(db.query("insert into public.enquiry_leads(name,phone,project_type,score) values ('Alex','919222222222','Residential',$1)", [score])).rejects.toThrow(/check constraint/);
  });
});

describe('Automation messages and quote links enforce allowed values and uniqueness', () => {
  it('The server cannot store a duplicate outbound dedupe key', async () => {
    await db.query("insert into public.outbound_messages(automation,dedupe_key) values ('lead_welcome','welcome-test')");
    await expect(db.query("insert into public.outbound_messages(automation,dedupe_key) values ('lead_welcome','welcome-test')")).rejects.toThrow(/unique constraint/);
  });
  it.each(['queued','sending','sent','delivered','read','failed','simulated','skipped'])('The server can record the %s outbound status', async status => {
    expect((await db.query("insert into public.outbound_messages(automation,status) values ('lead_welcome',$1) returning status", [status])).rows).toEqual([{status}]);
  });
  it('The server cannot store an unknown outbound status', async () => {
    await expect(db.query("insert into public.outbound_messages(automation,status) values ('lead_welcome','unknown')")).rejects.toThrow(/check constraint/);
  });
  it('The server cannot store an outbound body longer than 4000 characters', async () => {
    await expect(db.query("insert into public.outbound_messages(automation,body) values ('lead_welcome',$1)", ['x'.repeat(4001)])).rejects.toThrow(/check constraint/);
  });
  it('The server cannot store a quote token shorter than 32 characters', async () => {
    await expect(db.query("insert into public.quote_links(quote_id,token) select id,'short' from public.quotes limit 1")).rejects.toThrow(/check constraint/);
  });
  it('The server cannot duplicate a contact on the same channel', async () => {
    await expect(db.query("insert into public.conversations(contact) values ('919876543210')")).rejects.toThrow(/unique constraint/);
  });
});