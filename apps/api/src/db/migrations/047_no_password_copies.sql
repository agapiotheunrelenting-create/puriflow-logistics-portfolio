-- v161 (Ops' OWASP review; the owner, 22 October: "Both apps"): no copy of any password is kept. The sealed copies
-- kept since v140, and the record of who looked at them, are deleted with their tables. A reset shows the new
-- password once (Team logins), as it always has. PASSWORD_VAULT_KEY can then be taken out of Render.
delete from password_vault_views;
drop table if exists password_vault_views;
delete from password_vault;
drop table if exists password_vault;
-- The sealed copies also rode in the messages to the office (ops_events, kept after sending): taken out of each.
update ops_events set payload = payload - 'sealed' where kind = 'password-kept' and payload ? 'sealed';
