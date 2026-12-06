CREATE FUNCTION public.notify_conversation_message()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.notifications (user_id, type, title, action_url, metadata)
  SELECT participant.user_id,
    'new_message',
    'New message',
    '/messages?conversation=' || NEW.conversation_id::text,
    jsonb_build_object('conversationId', NEW.conversation_id, 'messageId', NEW.id)
  FROM public.conversation_participants participant
  WHERE participant.conversation_id = NEW.conversation_id
    AND participant.user_id <> NEW.sender_id;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.notify_conversation_message() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_conversation_message() TO service_role;

-- An idempotent send only inserts a message on its first successful request.
CREATE TRIGGER notify_conversation_message
AFTER INSERT ON public.messages
FOR EACH ROW EXECUTE FUNCTION public.notify_conversation_message();
