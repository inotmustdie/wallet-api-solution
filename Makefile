###############################
# Common defaults/definitions #
###############################

# Checks two given strings for equality.
eq = $(if $(or $(1),$(2)),$(and $(findstring $(1),$(2)),\
                                $(findstring $(2),$(1))),1)


###########
# Aliases #
###########

down: docker.down
logs: docker.logs
up: docker.up


###################
# Docker commands #
###################

# Stop Docker Compose environment and remove all related containers.
#
# Usage:
#	make docker.down

docker.down:
	-docker compose down --rmi=local -v


# Build the images, run migrations, and start two API replicas.
#
# Usage:
#	make docker.up [background=no]

docker.up: docker.down
	docker compose up --build -d --wait --wait-timeout 120
ifneq ($(background),yes)
	docker compose ps
endif


# Follow application logs.
#
# Usage:
#	make docker.logs

docker.logs:
	docker compose logs -f app migrate nginx


##################
# .PHONY section #
##################

.PHONY: down logs up \
        docker.down docker.logs docker.up
