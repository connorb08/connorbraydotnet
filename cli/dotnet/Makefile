.DEFAULT_GOAL := build

ARCH := $(shell uname -m)
ifeq ($(ARCH),aarch64)
  DEFAULT_RID := linux-musl-arm64
else ifeq ($(ARCH),arm64)
  DEFAULT_RID := linux-musl-arm64
else ifeq ($(ARCH),x86_64)
  DEFAULT_RID := linux-musl-x64
else
  $(error Unsupported architecture: $(ARCH))
endif

CONFIG ?= Debug
PUBLISH_CONFIG ?= Release
RID ?= $(DEFAULT_RID)
OUT_DIR ?= dist
LINKER ?= musl-gcc
LINKER_FLAVOR ?= lld
UPX ?= 1
RUN_ARGS ?=

.PHONY: clean build run publish

clean:
	rip bin/ obj/ $(OUT_DIR)/

build:
	dotnet build cli.csproj -c "$(CONFIG)"

run:
	dotnet run --project cli.csproj -c "$(CONFIG)" -- $(RUN_ARGS)

publish:
	dotnet publish cli.csproj \
		-c "$(PUBLISH_CONFIG)" \
		-r "$(RID)" \
		-o "$(OUT_DIR)" \
		-p:CppCompilerAndLinker="$(LINKER)" \
		-p:LinkerFlavor="$(LINKER_FLAVOR)"
	@if [ "$(UPX)" = "1" ] && command -v upx >/dev/null 2>&1; then \
		upx --best --lzma "$(OUT_DIR)/cli"; \
	fi
	@ls -lh "$(OUT_DIR)/cli"
	@file "$(OUT_DIR)/cli"
