// ===========================================================================
// TaskFlow CI/CD pipeline
//
// Trigger: every "git push" to GitHub -> webhook -> this pipeline.
// Stages : 1 Checkout -> 2 Build -> 3 Test -> 4 Docker Build -> 5 Deploy -> 6 Verify
//
// Jenkins runs in a container that talks to Docker Desktop through the
// mounted /var/run/docker.sock, so every "docker" command below builds and
// runs containers directly on your machine.
// ===========================================================================
pipeline {
    agent any

    // Start a build whenever GitHub sends a push webhook
    triggers {
        githubPush()
    }

    options {
        disableConcurrentBuilds()                       // one deployment at a time
        timestamps()                                    // time on every log line
        buildDiscarder(logRotator(numToKeepStr: '20'))  // keep the last 20 builds
        timeout(time: 30, unit: 'MINUTES')              // never hang forever
    }

    environment {
        COMPOSE_PROJECT_NAME = 'taskflow'
        IMAGE_TAG            = "${env.BUILD_NUMBER}"   // images: taskflow-<service>:<build number>
        DOCKER_BUILDKIT      = '1'
    }

    stages {

        stage('1. Git Checkout') {
            steps {
                echo 'Pulling the latest code from GitHub...'
                checkout scm
                script {
                    env.GIT_SHORT   = sh(script: 'git rev-parse --short HEAD', returnStdout: true).trim()
                    env.APP_VERSION = "${env.BUILD_NUMBER}-${env.GIT_SHORT}"
                    currentBuild.displayName = "#${env.BUILD_NUMBER} (${env.GIT_SHORT})"
                }
                sh 'git log -1 --pretty="Commit: %h | Author: %an | Message: %s"'
                echo "Version for this build: ${env.APP_VERSION}"
            }
        }

        stage('2. Build') {
            steps {
                echo 'Checking tools, validating docker-compose.yml and building the test image...'
                sh 'docker version --format "Docker engine {{.Server.Version}}"'
                sh 'docker compose version'
                sh 'docker compose config --quiet && echo "docker-compose.yml is valid"'
                // Installs all npm dependencies inside the "test" stage of backend/Dockerfile
                sh 'docker build --target test -t taskflow-backend-test:${IMAGE_TAG} ./backend'
            }
        }

        stage('3. Test') {
            steps {
                echo 'Running automated unit tests (Jest) inside a container...'
                sh '''
                    set +e
                    rm -rf reports && mkdir -p reports
                    docker rm -f taskflow-unit-tests-${BUILD_NUMBER} >/dev/null 2>&1
                    docker run --name taskflow-unit-tests-${BUILD_NUMBER} taskflow-backend-test:${IMAGE_TAG}
                    TEST_EXIT=$?
                    # Copy the JUnit report out of the container so Jenkins can show it
                    docker cp taskflow-unit-tests-${BUILD_NUMBER}:/app/reports/. reports/
                    docker rm -f taskflow-unit-tests-${BUILD_NUMBER} >/dev/null 2>&1
                    exit $TEST_EXIT
                '''
            }
            post {
                always {
                    junit allowEmptyResults: true, testResults: 'reports/junit.xml'
                }
            }
        }

        stage('4. Docker Build') {
            steps {
                echo "Building production images for all 4 services (tag ${env.IMAGE_TAG})..."
                sh 'docker compose build'
                sh '''
                    for svc in frontend backend database redis; do
                        docker tag taskflow-$svc:${IMAGE_TAG} taskflow-$svc:latest
                    done
                    docker image ls --filter "reference=taskflow-*" --format "table {{.Repository}}\\t{{.Tag}}\\t{{.Size}}"
                '''
            }
        }

        stage('5. Deploy') {
            steps {
                echo 'Deploying / updating containers with Docker Compose...'
                // Recreates only containers whose image changed; volumes (data) are kept
                sh 'docker compose up -d --no-build --remove-orphans'
                sh 'docker compose ps'
            }
        }

        stage('6. Verification') {
            steps {
                echo 'Verifying containers are healthy and the app works end to end...'
                sh 'bash scripts/verify.sh'
            }
        }
    }

    post {
        success {
            echo "SUCCESS: TaskFlow ${env.APP_VERSION} is live at http://localhost:3000"
        }
        failure {
            echo 'FAILED: container status and recent logs follow'
            sh 'docker compose ps -a || true'
            sh 'docker compose logs --tail=60 || true'
        }
        always {
            sh 'docker rmi taskflow-backend-test:${IMAGE_TAG} >/dev/null 2>&1 || true'
            sh 'bash scripts/cleanup-images.sh || true'
        }
    }
}
