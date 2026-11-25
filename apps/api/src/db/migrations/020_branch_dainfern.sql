-- The office's branch once called Fourways is Dainfern (Puriflow Ops
-- v94, the office on 30 September: "rename Fourways to Dainfern
-- everywhere"). The van counts a driver made at that shop are the
-- same shop's. "Dainfern / Fourways" — the delivery route — and the
-- suburb Fourways are places, not the branch, and stay as they are.
update van_counts set branch = 'Dainfern' where branch = 'Fourways';
