-- Stock purchase writes must require an authenticated store owner.
-- The function itself checks auth.uid() and private.is_store_owner().
REVOKE EXECUTE ON FUNCTION public.record_purchase_with_loose_units(uuid, uuid, numeric, numeric, numeric, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_purchase_with_loose_units(uuid, uuid, numeric, numeric, numeric, date, text, text) TO authenticated;
