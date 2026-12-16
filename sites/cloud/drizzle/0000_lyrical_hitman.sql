CREATE TABLE `notes` (
	`owner` text NOT NULL,
	`slot` text NOT NULL,
	`note` text NOT NULL,
	`proof` text NOT NULL,
	`digest` text NOT NULL,
	`created` integer NOT NULL,
	`unlock` integer NOT NULL,
	PRIMARY KEY(`owner`, `slot`)
);
