-- P5 threads, fix round (F-1, F-2 and F-3 of orchestration/reports/P5-round2-last-review.md), on 20261227150000.
--
--   F-1  A corrected message was written into the notices of everybody who had been told of it, also of people who lost the
--        record since. Now only into those of people who still read it; the others keep the wording they were sent. A removal
--        still empties all of them: nobody keeps a text that was taken back.
--        Emails and pushes hold no wording, only the title and the link (delivery.claim). One about a remark that waited until
--        its reader lost the record is not sent any more, as the digest leaves it out (20261227166000).
--   F-2  An answer that was being saved while the first message was corrected: asked again once the remark is locked.
--   F-3  A reaction on the first message was given for its wording: with another wording it is taken off.
create function pg_temp.patch_message_changes_fixes(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fn);
begin
  if length(v_def) - length(replace(v_def, p_old, '')) <> length(p_old) then
    raise exception 'P5 message changes, fixes: "%" was not found once in %', p_old, p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

do $$
begin
  perform pg_temp.patch_message_changes_fixes('threads.after_message_update()'::regprocedure, '  v_new uuid[];
begin
', '  v_new uuid[];
  v_told uuid[];
  v_spot text;
  v_readers uuid[];
begin
');
  perform pg_temp.patch_message_changes_fixes('threads.after_message_update()'::regprocedure, '  update public.notifications set body = left(new.body, 140) where thread_id = t.id and link_query = v_query;
  if public.current_person_id() is distinct from new.author_id then
    return null;
  end if;
', '  -- F-2: private.guard_message_edit asked before the remark was locked; an answer may have been saved since.
  if new.id = v_first and t.type <> ''note'' and public.current_person_id() is not distinct from new.author_id
     and (t.status <> ''open'' or exists (
       select 1 from public.thread_messages m
       where m.thread_id = t.id
         and (m.kind = ''message'' and m.author_id <> new.author_id and m.removed_at is null
              or m.kind = ''system'' and m.system_event in (''done_check'', ''resolved'', ''reopened'')))) then
    raise exception using errcode = ''42501'',
      message = ''Somebody has already answered this, so its wording stays. Write a new message instead (docs/03 §1)'';
  end if;
  -- The same for a task or decision that was made from it meanwhile (last review, L-2).
  if public.current_person_id() is not distinct from new.author_id and exists (
       select 1 from public.thread_messages m
       where m.thread_id = t.id and m.kind = ''system'' and m.system_event in (''promoted_task'', ''promoted_decision'')
         and m.attachments @> jsonb_build_array(jsonb_build_object(''message_id'', new.id))) then
    raise exception using errcode = ''42501'',
      message = ''A task or decision was made from this message, so its wording stays. Write a new message instead (docs/03 §1)'';
  end if;
  -- F-1: only for who still reads the record. All readers at once where that is known (task, brand, project, page, person);
  -- else each person who was told is asked about.
  v_told := array(select distinct n.recipient_id from public.notifications n where n.thread_id = t.id and n.link_query = v_query);
  if cardinality(v_told) > 0 then
    v_spot := threads.spot(t.record_type, t.page_key, t.anchor);
    v_readers := private.readers_of(t.record_type, t.record_id, v_spot);
    if v_readers is null then
      v_readers := array(select r from unnest(v_told) r where threads.person_sees(r, t.record_type, t.record_id, v_spot));
    end if;
    update public.notifications set body = left(new.body, 140)
    where thread_id = t.id and link_query = v_query and recipient_id = any (v_readers);
  end if;
  -- F-3
  if new.id = v_first then
    update public.message_reactions set emoji = ''none'' where message_id = new.id and emoji <> ''none'';
  end if;
  if public.current_person_id() is distinct from new.author_id then
    return null;
  end if;
');
  -- Asked last, only for what is about to go out: once for each message and channel.
  perform pg_temp.patch_message_changes_fixes('delivery.plan(public.notifications,text,timestamptz)'::regprocedure, '    o_detail := ''snoozed'';
    o_due := p_n.snoozed_until;
    return;
  end if;
', '    o_detail := ''snoozed'';
    o_due := p_n.snoozed_until;
    return;
  end if;
  -- P5: about a remark on a record its reader has lost since. An alert has its own rule (threads.notify, delivery.held_back).
  if p_n.thread_id is not null and p_n.alert_id is null and not exists (
       select 1 from public.threads th
       where th.id = p_n.thread_id
         and threads.person_sees(p_n.recipient_id, th.record_type, th.record_id, threads.spot(th.record_type, th.page_key, th.anchor))) then
    o_action := ''skip'';
    o_detail := ''no_access'';
    return;
  end if;
');
end $$;
comment on function threads.after_message_update() is
  'P5: a corrected message: the notices of people who still read the record say the new wording, people newly mentioned are told once, reactions on a first message are taken off, the owner of a remark who had read it sees a line; refused when somebody answered meanwhile. A removed one: all its notices are over, its files closed, and an answer taken back no longer answers the remark.';
