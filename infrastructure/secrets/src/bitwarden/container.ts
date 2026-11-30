import { config } from "./config";
import { createContainer, type InferCradleFromContainer } from "awilix";

export const container = createContainer().register({
	config,
});

export type Cradle = InferCradleFromContainer<typeof container>;
