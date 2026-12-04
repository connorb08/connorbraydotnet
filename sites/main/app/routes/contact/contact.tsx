import type { Route } from "../contact/+types/contact";
import type React from "react";
import { log } from "#app/log.server";
import { PageHeader } from "../../../components/page-header";
import { aboutMe } from "../../../data/about-me";
import styles from "./contact.module.scss";
import { Alert, Button, Field, Input, Textarea } from "components";
import { useRef } from "react";
import { FaLinkedin } from "react-icons/fa";
import { VscGithub, VscMail } from "react-icons/vsc";
import { useNavigation, useSubmit } from "react-router";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const meta: Route.MetaFunction = () => {
	return [
		{ title: "Contact - Connor Bray" },
		{ name: "description", content: "Get in touch with Connor Bray" },
	];
};

export async function action({ request }: Route.ActionArgs) {
	const formData = await request.formData();
	const field = (key: string) => {
		const value = formData.get(key);
		return typeof value === "string" ? value : "";
	};
	const name = field("name");
	const email = field("email");
	const subject = field("subject");
	const message = field("message");

	const errors: Record<string, string> = {};

	if (!name?.trim()) {
		errors.name = "Name is required";
	}

	if (!email?.trim()) {
		errors.email = "Email is required";
	} else if (!EMAIL_REGEX.test(email)) {
		errors.email = "Please enter a valid email address";
	}

	if (!subject?.trim()) {
		errors.subject = "Subject is required";
	}

	if (!message?.trim()) {
		errors.message = "Message is required";
	}

	if (Object.keys(errors).length > 0) {
		return { success: false, errors };
	}

	log.info("Contact form submission", { name, email, subject, message });

	return {
		success: true,
		message: "Thank you for your message! I'll get back to you soon.",
	};
}

export default function Contact({ actionData }: Route.ComponentProps) {
	const formRef = useRef<HTMLFormElement>(null);
	const navigation = useNavigation();
	const isSubmitting = navigation.state === "submitting";
	const submit = useSubmit();

	const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
		e.preventDefault();
		void submit(e.currentTarget, { method: "post" });
		formRef.current?.reset();
	};

	const errors = actionData?.errors;

	return (
		<div className={styles.contact}>
			<PageHeader
				path="~/contact"
				title="Get in touch"
				description="Have a project in mind or just want to say hello? I'd love to hear from you."
			/>

			<div className={styles.layout}>
				<form className={styles.form} method="post" onSubmit={handleSubmit} ref={formRef}>
					<div className={styles.formGrid}>
						<Field label="Name" name="name" error={errors?.name}>
							<Input name="name" placeholder="Your full name" required />
						</Field>

						<Field label="Email" name="email" error={errors?.email}>
							<Input
								name="email"
								type="email"
								placeholder="your.email@example.com"
								required
							/>
						</Field>
					</div>

					<Field label="Subject" name="subject" error={errors?.subject}>
						<Input name="subject" placeholder="What's this about?" required />
					</Field>

					<Field label="Message" name="message" error={errors?.message}>
						<Textarea
							name="message"
							placeholder="Tell me about your project, question, or just say hello..."
							rows={6}
							required
						/>
					</Field>

					<div className={styles.submitSection}>
						<Button type="submit" variant="primary" loading={isSubmitting}>
							{isSubmitting ? "Sending..." : "Send Message"}
						</Button>
					</div>
				</form>

				<ContactLinks />
			</div>

			{actionData?.success && (
				<Alert variant="success" title="Message sent">
					{actionData.message}
				</Alert>
			)}
		</div>
	);
}

function ContactLinks() {
	return (
		<aside className={styles.links}>
			<h2 className={styles.links__title}>Elsewhere</h2>
			<a className={styles.link} href={`mailto:${aboutMe.email}`}>
				<span className={styles.link__icon}>
					<VscMail aria-hidden />
				</span>
				<span className={styles.link__body}>
					<span className={styles.link__label}>Email</span>
					<span className={styles.link__value}>{aboutMe.email}</span>
				</span>
			</a>
			<a
				className={styles.link}
				href={aboutMe.linkedin}
				target="_blank"
				rel="noopener noreferrer"
			>
				<span className={styles.link__icon}>
					<FaLinkedin aria-hidden />
				</span>
				<span className={styles.link__body}>
					<span className={styles.link__label}>LinkedIn</span>
					<span className={styles.link__value}>
						in/{aboutMe.linkedin.split("/").pop()}
					</span>
				</span>
			</a>
			<a
				className={styles.link}
				href={aboutMe.github}
				target="_blank"
				rel="noopener noreferrer"
			>
				<span className={styles.link__icon}>
					<VscGithub aria-hidden />
				</span>
				<span className={styles.link__body}>
					<span className={styles.link__label}>GitHub</span>
					<span className={styles.link__value}>@{aboutMe.github.split("/").pop()}</span>
				</span>
			</a>
		</aside>
	);
}
