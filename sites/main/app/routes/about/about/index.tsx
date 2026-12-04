import type { AboutMeData } from "../../../../data/about-me";
import type { Resume, ResumeEducationData, ResumeExperienceData } from "schemas";
import { Image } from "#components/image/index";
import { Entry, EntrySkeleton, dateRange } from "./entry";
import style from "./style.module.scss";
import { Badge, Button } from "components";
import { Fragment, memo } from "react";
import { CiLocationOn } from "react-icons/ci";
import { FaBriefcase, FaGraduationCap, FaLinkedin, FaRegCalendar } from "react-icons/fa";
import { VscCloudDownload, VscGithub } from "react-icons/vsc";
import { Link } from "react-router";

export type LeadershipRole = {
	id: number;
	name: string;
	position: string;
	/** Square logo; without one the entry shows the name's first letter. */
	logo?: string;
};

type Props = {
	resume: Resume;
	leadershipRoles: LeadershipRole[];
	loading: boolean;
	aboutMe: AboutMeData;
};

function experience(resume: Resume): ResumeExperienceData["items"] {
	for (const section of resume.sections) {
		if (section.title === "Experience") {
			return section.items;
		}
	}
	return [];
}

function education(resume: Resume): ResumeEducationData["items"] {
	for (const section of resume.sections) {
		if (section.title === "Education") {
			return section.items;
		}
	}
	return [];
}

const SKILLS = [
	"Kubernetes",
	"Devops",
	".NET",
	"CI/CD",
	"TypeScript",
	"React",
	"Testing",
	"Web Development",
];

/** Sidebar: photo, name, CV link, quick facts and skills in one card. */
function Profile({ aboutMe }: { aboutMe: AboutMeData }) {
	return (
		<aside className={style.profile}>
			{/* Full width when stacked on small screens, about a third of 64rem beside the main column. */}
			<Image
				className={style.profile__cover}
				src="/um_mall.jpeg"
				alt=""
				width={400}
				widths={[400, 700, 1000, 1400]}
				sizes="(max-width: 64rem) 100vw, 340px"
				priority
			/>
			<div className={style.profile__body}>
				{/* Width only: Cloudflare keeps the aspect ratio and CSS crops it to a square. */}
				<Image
					className={style.profile__headshot}
					src="/headshot2.jpeg"
					alt="Connor Bray"
					width={88}
					priority
				/>
				<h2 className={style.profile__name}>{aboutMe.name}</h2>
				<p className={style.profile__title}>{aboutMe.title}</p>
				<Button
					variant="primary"
					className={style.profile__cv}
					nativeButton={false}
					render={
						<Link
							to="https://resume.connorbray.net"
							target="_blank"
							rel="noopener noreferrer"
						/>
					}
				>
					<VscCloudDownload aria-hidden /> Download CV
				</Button>
			</div>

			<dl className={style.facts}>
				<div>
					<dt>Location</dt>
					<dd>{aboutMe.location}</dd>
				</div>
			</dl>

			<div className={style.skills}>
				<h2 className={style.label}>Skills</h2>
				<div className={style.skills__list}>
					{SKILLS.map((skill) => (
						<Badge key={skill} variant="neutral">
							{skill}
						</Badge>
					))}
				</div>
			</div>
		</aside>
	);
}

const About = memo(function About({ resume, leadershipRoles, loading, aboutMe }: Props) {
	const jobs = experience(resume);
	const schools = education(resume);

	return (
		<div className={style.about}>
			<Profile aboutMe={aboutMe} />

			<div className={style.main}>
				<section className={style.card}>
					<h1 className={style.intro__title}>About me</h1>
					<p className={style.intro__summary}>{aboutMe.summary}</p>
					<div className={style.intro__links}>
						<a
							href={aboutMe.github}
							aria-label="GitHub"
							target="_blank"
							rel="noopener noreferrer"
						>
							<VscGithub aria-hidden />
						</a>
						<a
							href={aboutMe.linkedin}
							aria-label="LinkedIn"
							target="_blank"
							rel="noopener noreferrer"
						>
							<FaLinkedin aria-hidden />
						</a>
					</div>
				</section>

				<section className={style.card}>
					<h2 className={style.label}>Career</h2>
					{loading ? (
						<EntrySkeleton />
					) : (
						jobs.map((job, index) => (
							<Fragment key={`${job.company}-${job.title}`}>
								{index > 0 && <hr className={style.divider} />}
								<Entry
									logo="https://content.connorbray.net/images/tyler.png"
									heading={job.title}
									meta={[
										{ icon: <FaBriefcase />, text: job.company },
										{ icon: <CiLocationOn />, text: job.location },
										{
											icon: <FaRegCalendar />,
											text: dateRange(job.startDate, job.endDate),
										},
									]}
									bullets={job.about}
								/>
							</Fragment>
						))
					)}
				</section>

				<section className={style.card}>
					<h2 className={style.label}>Education</h2>
					{loading ? (
						<EntrySkeleton />
					) : (
						schools.map((school, index) => (
							<Fragment key={school.school}>
								{index > 0 && <hr className={style.divider} />}
								<Entry
									logo="https://content.connorbray.net/images/maine.png"
									heading={school.degree}
									meta={[
										{ icon: <FaGraduationCap />, text: school.school },
										{ icon: <CiLocationOn />, text: school.location },
										{
											icon: <FaRegCalendar />,
											text: dateRange(school.startDate, school.endDate),
										},
									]}
									bullets={school.about}
								/>
							</Fragment>
						))
					)}
				</section>

				{leadershipRoles.length > 0 && (
					<section className={style.card}>
						<h2 className={style.label}>Leadership</h2>
						{leadershipRoles.map((role, index) => (
							<Fragment key={role.id}>
								{index > 0 && <hr className={style.divider} />}
								<Entry
									logo={role.logo}
									heading={role.name}
									meta={[{ icon: <FaBriefcase />, text: role.position }]}
								/>
							</Fragment>
						))}
					</section>
				)}
			</div>
		</div>
	);
});

export { About };
