-- Single-user mode: the API hardcodes userId = 1 until auth exists.
INSERT INTO `users` (`id`, `name`, `units`) VALUES (1, 'me', 'kg') ON CONFLICT(`id`) DO NOTHING;
