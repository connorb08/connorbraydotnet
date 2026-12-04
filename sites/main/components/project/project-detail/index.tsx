import type { ResumeProjectData } from "schemas";
import style from "./style.module.scss";
import { Badge, Button } from "components";

type ResumeProject = ResumeProjectData["items"][number];

const EMPTY_ITEMS: string[] = [];

interface ProjectDetailProps {
	project: ResumeProject;
	// Extended project data for full page view
	technologies?: string[];
	repositoryUrl?: string;
	liveUrl?: string;
	challenges?: string[];
	solutions?: string[];
	features?: string[];
	heroElement?: React.ReactNode | null | undefined;
}

// oxlint-disable max-lines-per-function -- Component function is long but necessary for coverage.
export function ProjectDetail({
	project,
	technologies = EMPTY_ITEMS,
	repositoryUrl,
	liveUrl,
	challenges = EMPTY_ITEMS,
	solutions = EMPTY_ITEMS,
	features = EMPTY_ITEMS,
	heroElement = null,
}: ProjectDetailProps) {
	return (
		<article className={style.projectDetail}>
			{/* Hero Section */}
			<header className={style.projectDetail__hero}>
				<div className={style.projectDetail__heroContent}>
					<h1 className={style.projectDetail__title}>{project.name}</h1>
					{project.description && (
						<p className={style.projectDetail__description}>{project.description}</p>
					)}

					{/* Action buttons */}
					<div className={style.projectDetail__actions}>
						{liveUrl && (
							<Button
								variant="primary"
								nativeButton={false}
								render={
									<a
										href={liveUrl}
										target="_blank"
										rel="noopener noreferrer"
										aria-label="View Live Project"
									/>
								}
							>
								View Live Project
							</Button>
						)}
						{repositoryUrl && (
							<Button
								variant="secondary"
								nativeButton={false}
								render={
									<a
										href={repositoryUrl}
										target="_blank"
										rel="noopener noreferrer"
										aria-label="View Code"
									/>
								}
							>
								View Code
							</Button>
						)}
					</div>
				</div>

				{/* Hero element / image */}
				{heroElement && (
					<div className={style.projectDetail__heroElement}>{heroElement}</div>
				)}
			</header>

			{/* Main content */}
			<main className={style.projectDetail__content}>
				{/* About section */}
				{project.about && project.about.length > 0 && (
					<section className={style.projectDetail__section}>
						<h2 className={style.projectDetail__sectionTitle}>About This Project</h2>
						<ul className={style.projectDetail__list}>
							{project.about.map((detail, index) => (
								<li key={index} className={style.projectDetail__listItem}>
									{detail}
								</li>
							))}
						</ul>
					</section>
				)}

				{/* Technologies */}
				{technologies.length > 0 && (
					<section className={style.projectDetail__section}>
						<h2 className={style.projectDetail__sectionTitle}>Technologies Used</h2>
						<div className={style.projectDetail__technologies}>
							{technologies.map((tech, index) => (
								<Badge key={index} variant="neutral">
									{tech}
								</Badge>
							))}
						</div>
					</section>
				)}

				{/* Features */}
				{features.length > 0 && (
					<section className={style.projectDetail__section}>
						<h2 className={style.projectDetail__sectionTitle}>Key Features</h2>
						<ul className={style.projectDetail__list}>
							{features.map((feature, index) => (
								<li key={index} className={style.projectDetail__listItem}>
									{feature}
								</li>
							))}
						</ul>
					</section>
				)}

				{/* Challenges and Solutions */}
				{(challenges.length > 0 || solutions.length > 0) && (
					<section className={style.projectDetail__section}>
						<h2 className={style.projectDetail__sectionTitle}>Challenges & Solutions</h2>
						<div className={style.projectDetail__challengesSolutions}>
							{challenges.length > 0 && (
								<div className={style.projectDetail__challenges}>
									<h3 className={style.projectDetail__subsectionTitle}>Challenges</h3>
									<ul className={style.projectDetail__list}>
										{challenges.map((challenge, index) => (
											<li key={index} className={style.projectDetail__listItem}>
												{challenge}
											</li>
										))}
									</ul>
								</div>
							)}
							{solutions.length > 0 && (
								<div className={style.projectDetail__solutions}>
									<h3 className={style.projectDetail__subsectionTitle}>Solutions</h3>
									<ul className={style.projectDetail__list}>
										{solutions.map((solution, index) => (
											<li key={index} className={style.projectDetail__listItem}>
												{solution}
											</li>
										))}
									</ul>
								</div>
							)}
						</div>
					</section>
				)}
			</main>
		</article>
	);
}
