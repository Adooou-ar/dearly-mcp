CREATE TABLE `presents` (
	`owner` text NOT NULL,
	`slot` text NOT NULL,
	`title` text NOT NULL,
	`event_date` text NOT NULL,
	`prepare` integer NOT NULL,
	`unlock` integer NOT NULL,
	`recipient` text NOT NULL,
	`sender` text NOT NULL,
	`state` text NOT NULL,
	`preset` text,
	`greeting` text,
	`card` text,
	`kind` text,
	`extra` text,
	`sealed` integer,
	`released` integer,
	`opened` integer,
	`token` text NOT NULL,
	PRIMARY KEY(`owner`, `slot`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `presents_token_unique` ON `presents` (`token`);