import { NotFoundPage } from "#components/error-page/index";
import { data } from "react-router";

/** Answer with a real 404 status, so search engines don't index missing pages. */
export function loader() {
	return data(null, { status: 404 });
}

export function meta() {
	return [
		{ title: "404: Not Found" },
		{ name: "description", content: "Page not found." },
	];
}

export default function NotFound() {
	return <NotFoundPage />;
}
